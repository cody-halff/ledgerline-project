import type { Settings } from "../types";

export type LedgerRow = { invoice_id: string; customer_id: string; due_date: string; amount: number | string; status: string; paid_date: string | null; payment_method: string | null };

const DAY = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/**
 * Two sets of figures from the whole invoice ledger that only change with the books date.
 *
 * Write-offs: card invoices written off, by the year in which they reached the write-off age.
 *
 * Volumes: how many reminders a week the schedule produced over the last 12 months, counting an invoice
 * at a stage if it was still unpaid on that stage's day. These are the most there could be: holds for
 * payments, disputes and escalations take some out. Card invoices get card notices, not reminders.
 */
export function ledgerFigures(all: LedgerRow[], receiptsLastYear: number, asOf: string, settings: Settings, topIds: Set<string>) {
  const yearAgo = shift(asOf, -365);
  const twoYearsAgo = shift(asOf, -730);
  const writeoffs = { lastYear: { invoices: 0, amount: 0 }, yearBefore: { invoices: 0, amount: 0 } };
  const count = { courtesy: 0, first: 0, second: 0, final: 0, personOnly: 0, cardFailures: 0 };
  const unpaidOn = (r: LedgerRow, day: string) => day <= asOf && (r.paid_date === null || String(r.paid_date) > day);
  const stages: ["courtesy" | "first" | "second" | "final", number][] = [
    ["courtesy", settings.stage_days.courtesy],
    ["first", settings.stage_days.first],
    ["second", settings.stage_days.second],
    ["final", settings.stage_days.final],
  ];
  for (const r of all) {
    const due = String(r.due_date);
    if (r.status === "written_off") {
      const at = shift(due, settings.writeoff_days);
      const bucket = at > yearAgo && at <= asOf ? writeoffs.lastYear : at > twoYearsAgo && at <= yearAgo ? writeoffs.yearBefore : null;
      if (bucket) {
        bucket.invoices += 1;
        bucket.amount += Number(r.amount);
      }
    }
    if (due <= yearAgo || due > asOf) continue;
    if (r.payment_method === "card") {
      // A card is charged on the invoice date; it failed if the invoice was still unpaid a few days later.
      if (unpaidOn(r, shift(due, settings.card_notice_after_days))) count.cardFailures += 1;
      continue;
    }
    const top = topIds.has(String(r.customer_id));
    for (const [stage, days] of stages) {
      if (!unpaidOn(r, shift(due, days))) continue;
      count[stage] += 1;
      if (top || stage === "second" || stage === "final") count.personOnly += 1;
    }
  }
  const perWeek = (n: number) => Math.round((n / 52) * 10) / 10;
  writeoffs.lastYear.amount = Math.round(writeoffs.lastYear.amount);
  writeoffs.yearBefore.amount = Math.round(writeoffs.yearBefore.amount);
  return {
    writeoffs,
    volumes: {
      courtesy: perWeek(count.courtesy),
      first: perWeek(count.first),
      second: perWeek(count.second),
      final: perWeek(count.final),
      personOnly: perWeek(count.personOnly),
      cardFailures: perWeek(count.cardFailures),
      receipts: perWeek(receiptsLastYear),
    },
  };
}
