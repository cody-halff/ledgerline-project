import type { Customer, Invoice, Payment, PaymentMatch } from "../types";

const STOP = new Set(["llp", "group", "co", "partners", "the", "and", "inc", "ltd", "llc"]);

export function nameTokens(name: string | null | undefined): string[] {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[&+]/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function invoiceRefFromText(text: string | null | undefined): string | null {
  const m = /(?:INV-?|Invoice\s*|inv)\s*(\d{5})\b/i.exec(text ?? "");
  return m ? `INV-${m[1]}` : null;
}

/**
 * Match one bank or Stripe receipt against the open invoices, using only what the
 * receipt line shows: memo, payer name and amount.
 *
 * The bar to HOLD a reminder is low (any candidate). The bar to APPLY cash is
 * high (exactly one candidate, found by invoice number or by name plus amount).
 */
export function matchPayment(
  payment: Payment,
  openInvoices: Invoice[],
  customers: Customer[],
): PaymentMatch {
  const openById = new Map(openInvoices.map((i) => [i.invoice_id, i]));

  // 1. Invoice number in the memo.
  const ref = invoiceRefFromText(payment.memo);
  if (ref && openById.has(ref)) {
    const inv = openById.get(ref)!;
    return {
      payment_id: payment.payment_id,
      how: "memo",
      confidence: "confident",
      candidates: [ref],
      proposed_invoice_id: ref,
      customer_ids: [inv.customer_id],
    };
  }

  // 2. Payer name: every distinctive word of the payer must appear in the customer name.
  const payer = nameTokens(payment.payer_name).filter((t) => !STOP.has(t));
  const matchedCustomers =
    payer.length === 0
      ? []
      : customers.filter((c) => {
          const tokens = new Set(nameTokens(c.name));
          return payer.every((t) => tokens.has(t));
        });
  const custIds = new Set(matchedCustomers.map((c) => c.customer_id));
  const theirs = openInvoices.filter((i) => custIds.has(i.customer_id));
  const exact = theirs.filter((i) => i.amount === payment.amount);

  if (exact.length === 1) {
    return {
      payment_id: payment.payment_id,
      how: "name+amount",
      confidence: "confident",
      candidates: [exact[0].invoice_id],
      proposed_invoice_id: exact[0].invoice_id,
      customer_ids: [exact[0].customer_id],
    };
  }
  if (exact.length > 1) {
    return {
      payment_id: payment.payment_id,
      how: "name+amount",
      confidence: "ambiguous",
      candidates: exact.map((i) => i.invoice_id),
      proposed_invoice_id: null,
      customer_ids: [...new Set(exact.map((i) => i.customer_id))],
    };
  }
  if (theirs.length > 0) {
    return {
      payment_id: payment.payment_id,
      how: "name only",
      confidence: "customer_only",
      candidates: theirs.map((i) => i.invoice_id),
      proposed_invoice_id: null,
      customer_ids: [...custIds],
    };
  }

  // 3. Amount alone, across all customers.
  const byAmount = openInvoices.filter((i) => i.amount === payment.amount);
  if (byAmount.length > 0) {
    return {
      payment_id: payment.payment_id,
      how: "amount only",
      confidence: "ambiguous",
      candidates: byAmount.map((i) => i.invoice_id),
      proposed_invoice_id: null,
      customer_ids: [...new Set(byAmount.map((i) => i.customer_id))],
    };
  }

  return {
    payment_id: payment.payment_id,
    how: "none",
    confidence: "none",
    candidates: [],
    proposed_invoice_id: null,
    customer_ids: [],
  };
}
