/*
 * Backtest of the payment check on every historical wire, ACH and cheque receipt.
 *
 * For each receipt we rebuild what was open on the day the money arrived and ask the
 * matcher which invoice it is for, using only the bank line. Then we do it again with
 * the bank lines deliberately degraded, the way a real bank feed degrades them.
 *
 *   npx tsx scripts/backtest.ts
 */
import { loadCustomers, loadInvoices, loadPayments } from "../lib/data-files";
import { addDays } from "../lib/engine/dates";
import { DEFAULT_MATCH_OPTIONS, matchPayment, type MatchOptions } from "../lib/engine/match";
import type { Customer, Invoice, Payment } from "../lib/types";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ABBREV: [RegExp, string][] = [
  [/engineering|engineers/gi, "ENG"],
  [/consulting/gi, "CONSULT"],
  [/architecture|architects/gi, "ARCH"],
  [/partners/gi, "PTNRS"],
  [/advisory/gi, "ADV"],
  [/accounting/gi, "ACCTG"],
  [/chartered accountants/gi, "CA"],
  [/strategy/gi, "STRAT"],
  [/design partnership/gi, "DSGN PSHIP"],
  [/technology/gi, "TECH"],
  [/group/gi, "GRP"],
];
const THIRD_PARTY = ["BILL.COM", "MERIDIAN TRUST CO", "J HARGREAVES", "TRANSFERWISE INC", "PAYABLES CLEARING"];
const PREFIX = ["ACH PMT ", "WIRE FROM ", "ORIG CO NAME: ", "PAYMENT FROM "];

type Noise = { name: string; memo: string; amount: string };

function degrade(p: Payment, rand: () => number): { payment: Payment; noise: Noise } {
  const noise: Noise = { name: "as sent", memo: "as sent", amount: "as sent" };
  let name = p.payer_name ?? "";
  const r = rand();
  if (r < 0.3) {
    name = name.toUpperCase().slice(0, 14).trim();
    noise.name = "cut to 14 characters";
  } else if (r < 0.45) {
    for (const [re, to] of ABBREV) name = name.replace(re, to);
    name = name.toUpperCase();
    noise.name = "abbreviated";
  } else if (r < 0.55) {
    const letters = [...name];
    const idx = 1 + Math.floor(rand() * Math.max(1, letters.length - 2));
    if (rand() < 0.5) letters.splice(idx, 1);
    else [letters[idx - 1], letters[idx]] = [letters[idx], letters[idx - 1]];
    name = letters.join("");
    noise.name = "one typo";
  } else if (r < 0.65) {
    name = PREFIX[Math.floor(rand() * PREFIX.length)] + name.toUpperCase();
    noise.name = "bank prefix added";
  } else if (r < 0.75) {
    name = THIRD_PARTY[Math.floor(rand() * THIRD_PARTY.length)];
    noise.name = "paid by a third party";
  }

  let memo = p.memo;
  const m = rand();
  if (m < 0.4) {
    memo = null;
    noise.memo = "blank";
  } else if (m < 0.5 && memo && /\d{5}/.test(memo)) {
    memo = memo.replace(/\d{5}/, (d) => {
      const i = Math.floor(rand() * 5);
      const digit = String((+d[i] + 1 + Math.floor(rand() * 8)) % 10);
      return d.slice(0, i) + digit + d.slice(i + 1);
    });
    noise.memo = "invoice number mistyped";
  }

  let amount = p.amount;
  const a = rand();
  if (a < 0.08) {
    amount = p.amount - [15, 25, 35][Math.floor(rand() * 3)];
    noise.amount = "short by a bank fee";
  } else if (a < 0.11) {
    amount = Math.round(p.amount / 2);
    noise.amount = "half paid";
  }
  return { payment: { ...p, payer_name: name, memo, amount }, noise };
}

type Outcome = "right invoice, outright" | "right invoice among several, held for a person" | "WRONG invoice proposed" | "MISSED: right invoice not held";

function evaluate(label: string, payments: { payment: Payment; truth: string; noise?: Noise }[], invoices: Invoice[], customers: Customer[], options: MatchOptions) {
  const counts: Record<Outcome, number> = {
    "right invoice, outright": 0,
    "right invoice among several, held for a person": 0,
    "WRONG invoice proposed": 0,
    "MISSED: right invoice not held": 0,
  };
  // A missed receipt the tool could place nowhere now stops automatic sending until a person places it.
  let missedUnplaced = 0;
  let missedElsewhere = 0;
  let extraHeld = 0;
  let maxExtra = 0;
  const failures: string[] = [];
  const byNoise: Record<string, { n: number; bad: number }> = {};
  // Index invoices by issue date for a quick "open on this day" filter.
  for (const { payment, truth, noise } of payments) {
    const day = payment.received_date;
    const open = invoices.filter(
      (i) =>
        i.issue_date <= day &&
        (i.paid_date === null ? !(i.status === "written_off" && addDays(i.due_date, 150) < day) : i.paid_date >= day),
    );
    const m = matchPayment(payment, open, customers, options);
    const held = m.candidates.includes(truth);
    let outcome: Outcome;
    if (m.proposed_invoice_id === truth) outcome = "right invoice, outright";
    else if (m.proposed_invoice_id && m.proposed_invoice_id !== truth) outcome = "WRONG invoice proposed";
    else if (held) outcome = "right invoice among several, held for a person";
    else outcome = "MISSED: right invoice not held";
    counts[outcome] += 1;
    if (outcome.startsWith("MISSED")) {
      if (m.how === "none") missedUnplaced += 1;
      else missedElsewhere += 1;
    }
    const extra = m.candidates.filter((c) => c !== truth).length;
    extraHeld += extra;
    maxExtra = Math.max(maxExtra, extra);
    const bad = outcome.startsWith("WRONG") || outcome.startsWith("MISSED");
    if (noise) {
      for (const k of [`name: ${noise.name}`, `memo: ${noise.memo}`, `amount: ${noise.amount}`]) {
        byNoise[k] ??= { n: 0, bad: 0 };
        byNoise[k].n += 1;
        if (bad) byNoise[k].bad += 1;
      }
    }
    if (bad && failures.length < 12) {
      failures.push(
        `  ${outcome} | payer "${payment.payer_name}" memo "${payment.memo ?? ""}" $${payment.amount} on ${day} | true ${truth} | tool said ${m.how}: ${m.candidates.slice(0, 4).join(", ") || "nothing"}${noise ? ` | noise: ${noise.name}; memo ${noise.memo}; amount ${noise.amount}` : ""}`,
      );
    }
  }
  const n = payments.length;
  console.log(`\n=== ${label} (${n} receipts) ===`);
  for (const [k, v] of Object.entries(counts)) console.log(`${String(v).padStart(5)}  ${((v / n) * 100).toFixed(1).padStart(5)}%  ${k}`);
  console.log(`of the missed: ${missedUnplaced} the tool could place nowhere (these stop automatic sending until a person places them), ${missedElsewhere} it held against other invoices only`);
  console.log(`other invoices held alongside the right one: ${extraHeld} in total, ${(extraHeld / n).toFixed(2)} per receipt, most on one receipt ${maxExtra}`);
  if (Object.keys(byNoise).length) {
    console.log("failures by kind of damage:");
    for (const [k, v] of Object.entries(byNoise).sort()) console.log(`  ${k.padEnd(34)} ${String(v.bad).padStart(4)} of ${String(v.n).padStart(4)}  (${((v.bad / v.n) * 100).toFixed(1)}%)`);
  }
  if (failures.length) console.log("examples of what it got wrong:\n" + failures.join("\n"));
  return counts;
}

const customers = loadCustomers() as unknown as Customer[];
const invoices = loadInvoices() as unknown as Invoice[];
const invById = new Map(invoices.map((i) => [i.invoice_id, i]));
const hist = (loadPayments() as unknown as Payment[]).filter((p) => p.method !== "card" && p.invoice_id && invById.has(p.invoice_id));
const clean = hist.map((p) => ({ payment: { ...p, invoice_id: null }, truth: p.invoice_id! }));
const rand = rng(20261031);
const messy = hist.map((p) => {
  const d = degrade({ ...p, invoice_id: null }, rand);
  return { payment: d.payment, truth: p.invoice_id!, noise: d.noise };
});

evaluate("Bank lines as they are in the data room", clean, invoices, customers, DEFAULT_MATCH_OPTIONS);
evaluate("Bank lines deliberately degraded", messy, invoices, customers, DEFAULT_MATCH_OPTIONS);
if (process.argv.includes("--sweep")) {
  for (const after of [45, 90, 100000]) {
    evaluate(`Degraded, same-amount window up to ${after} days after due`, messy, invoices, customers, { ...DEFAULT_MATCH_OPTIONS, amountWindowAfter: after, amountWindowBefore: after === 100000 ? 100000 : 30 });
  }
}
