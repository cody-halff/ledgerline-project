import type { Customer, Invoice, Payment, PaymentMatch } from "../types";
import { daysBetween } from "./dates";

const STOP = new Set(["llp", "group", "grp", "co", "partners", "the", "and", "inc", "ltd", "llc", "pllc", "plc"]);
const BANK_NOISE = /^(?:ach\s+(?:pmt|payment|credit)|wire\s+(?:from|in|transfer)|orig\s+co\s+name|payment\s+from|pmt\s+from|incoming\s+wire|deposit)\s*[:\-]?\s*/i;

export type MatchOptions = {
  /** An amount-only match must have been received no earlier than this many days before the due date. */
  amountWindowBefore: number;
  /** ...and no later than this many days after the due date. */
  amountWindowAfter: number;
  /** A payment short by up to this much (bank fees) still counts as a near match, for a person to confirm. */
  shortPayTolerance: number;
};

export const DEFAULT_MATCH_OPTIONS: MatchOptions = {
  amountWindowBefore: 30,
  amountWindowAfter: 150,
  shortPayTolerance: 50,
};

export function nameTokens(name: string | null | undefined): string[] {
  return String(name ?? "")
    .toLowerCase()
    .replace(BANK_NOISE, "")
    .replace(/[&+]/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function invoiceRefFromText(text: string | null | undefined): string | null {
  const m = /(?:INV-?|Invoice\s*|inv)\s*(\d{5})\b/i.exec(text ?? "");
  return m ? `INV-${m[1]}` : null;
}

function isSubsequence(short: string, long: string): boolean {
  let i = 0;
  for (const ch of long) if (ch === short[i]) i += 1;
  return i === short.length;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      // substitution, or two adjacent letters swapped
      if (a[i] === b[j + 1] && a[i + 1] === b[j]) {
        i += 2;
        j += 2;
      } else {
        i += 1;
        j += 1;
      }
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Does a word from the bank line plausibly stand for a word in the customer's name? */
function tokenMatches(payerTok: string, custTok: string): boolean {
  if (payerTok === custTok) return true;
  // Bank fields truncate, and people abbreviate: "eng", "consult", "arch".
  if (payerTok.length >= 3 && custTok.startsWith(payerTok)) return true;
  // Abbreviations that drop letters: "ptnrs", "acctg", "dsgn".
  if (
    payerTok.length >= 3 &&
    payerTok[0] === custTok[0] &&
    payerTok.length >= custTok.length * 0.4 &&
    isSubsequence(payerTok, custTok)
  ) {
    return true;
  }
  // One typo in a longer word.
  if (payerTok.length >= 5 && editDistanceAtMostOne(payerTok, custTok)) return true;
  return false;
}

export function customersForPayer(payerName: string | null | undefined, customers: Customer[]): Customer[] {
  const all = nameTokens(payerName).filter((t) => !STOP.has(t));
  // Bank fields cut names mid-word, leaving one or two stray letters at the end. Ignore those fragments.
  const long = all.filter((t) => t.length >= 3);
  const payer = long.length ? long : all;
  if (payer.length === 0) return [];
  return customers.filter((c) => {
    const tokens = nameTokens(c.name);
    // The first distinctive word must line up with the customer's first word, so "Hale" does not match "Nair & Hale".
    const firstCust = tokens.find((t) => !STOP.has(t));
    if (!firstCust || !tokenMatches(payer[0], firstCust)) return false;
    return payer.every((p) => tokens.some((t) => tokenMatches(p, t)));
  });
}

/**
 * Match one bank or Stripe receipt against the open invoices, using only what the
 * receipt line shows: memo, payer name, amount and date.
 *
 * The bar to HOLD a reminder is low: any plausible candidate is held.
 * The bar to APPLY cash is high: exactly one candidate, found by invoice number
 * or by customer plus exact amount.
 */
export function matchPayment(
  payment: Payment,
  openInvoices: Invoice[],
  customers: Customer[],
  options: MatchOptions = DEFAULT_MATCH_OPTIONS,
): PaymentMatch {
  const openById = new Map(openInvoices.map((i) => [i.invoice_id, i]));
  const result = (
    how: PaymentMatch["how"],
    confidence: PaymentMatch["confidence"],
    invs: Invoice[],
    proposed: string | null,
  ): PaymentMatch => ({
    payment_id: payment.payment_id,
    how,
    confidence,
    candidates: invs.map((i) => i.invoice_id),
    proposed_invoice_id: proposed,
    customer_ids: [...new Set(invs.map((i) => i.customer_id))],
  });

  const matched = customersForPayer(payment.payer_name, customers);
  const custIds = new Set(matched.map((c) => c.customer_id));
  const theirs = openInvoices.filter((i) => custIds.has(i.customer_id));

  // 1. Invoice number in the memo. Trusted outright only when the amount or the payer agrees with it,
  //    because a mistyped number can point at someone else's invoice.
  const ref = invoiceRefFromText(payment.memo);
  if (ref && openById.has(ref)) {
    const inv = openById.get(ref)!;
    const amountAgrees = inv.amount === payment.amount;
    const payerAgrees = custIds.has(inv.customer_id);
    if (amountAgrees || payerAgrees) {
      return result("memo", amountAgrees ? "confident" : "ambiguous", [inv], amountAgrees ? ref : null);
    }
    // The number points at an invoice that fits neither the amount nor the payer, so it may be mistyped.
    // Hold it, hold the payer's own invoices, and hold anything else for exactly this amount.
    const sameAmount = openInvoices.filter((i) => i.amount === payment.amount);
    const pool = [inv, ...theirs, ...sameAmount].filter((x, idx, arr) => arr.findIndex((y) => y.invoice_id === x.invoice_id) === idx);
    return result("memo", "ambiguous", pool, null);
  }

  // 2. Same customer, exact amount.
  const exact = theirs.filter((i) => i.amount === payment.amount);
  if (exact.length === 1) return result("name+amount", "confident", exact, exact[0].invoice_id);
  if (exact.length > 1) return result("name+amount", "ambiguous", exact, null);

  // 3. Same customer, amount differs (short-paid, part-paid or several invoices at once): hold all of theirs.
  if (theirs.length > 0) return result("name only", "customer_only", theirs, null);

  // 4. No customer recognised. Same amount counts only inside a date window around the due date,
  //    so a common price does not hold unrelated customers' invoices.
  const inWindow = (i: Invoice) => {
    const d = daysBetween(i.due_date, payment.received_date);
    return d >= -options.amountWindowBefore && d <= options.amountWindowAfter;
  };
  const byAmount = openInvoices.filter(
    (i) =>
      inWindow(i) &&
      payment.amount <= i.amount &&
      i.amount - payment.amount <= (i.amount === payment.amount ? 0 : options.shortPayTolerance),
  );
  const exactAmount = byAmount.filter((i) => i.amount === payment.amount);
  const pool = exactAmount.length ? exactAmount : byAmount;
  if (pool.length > 0) return result("amount only", "ambiguous", pool, null);

  return result("none", "none", [], null);
}
