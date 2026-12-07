import { briefTag, readForBrief, type BriefRead } from "./ai/brief";
import { db, fetchAll } from "./db";
import type { InvoiceState, Settings } from "./types";

export type Contract = {
  customer_id: string;
  term_start: string;
  term_end: string;
  plan: string | null;
  seats: number;
  price_per_seat_per_month: number;
  platform_fee: number;
  arr: number;
  change_type: string | null;
};

export type Arithmetic = {
  plan: string;
  seats: number;
  price: number;
  months: number;
  seatCharge: number;
  platformFee: number;
  expected: number;
  invoiced: number;
  matches: boolean;
  term: string;
  change: string;
} | null;

export type Brief = BriefRead & {
  arithmetic: Arithmetic;
  /** What the invoice would be if the customer's stated numbers are right. Null when the records cannot say. */
  credit: number | null;
  corrected: number | null;
  creditHow: string;
  atStake: number;
};

export type DisputeRow = {
  invoice_id: string;
  ticket_ids: string[];
  brief: Brief;
  brief_reader: string | null;
  status: "to_decide" | "to_approve" | "to_reissue" | "corrected" | "stands";
  decision: "customer_right" | "invoice_stands" | null;
  credit: number | null;
  corrected_amount: number | null;
  decision_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  closed_at: string | null;
  sent_to_owner_at: string | null;
  created_at: string;
};

const round = (n: number) => Math.round(n * 100) / 100;

/** The contract term in force on the invoice's issue date, and what that term says the invoice should total. */
export function arithmeticFor(contracts: Contract[], invoice: { issue_date: string; amount: number; months: number }): Arithmetic {
  const c = contracts.find((x) => x.term_start <= invoice.issue_date && x.term_end >= invoice.issue_date) ?? [...contracts].sort((a, b) => b.term_start.localeCompare(a.term_start))[0];
  if (!c) return null;
  const seatCharge = round(c.seats * c.price_per_seat_per_month * invoice.months);
  const platformFee = round((c.platform_fee * invoice.months) / 12);
  const expected = round(seatCharge + platformFee);
  return {
    plan: c.plan ?? "",
    seats: c.seats,
    price: c.price_per_seat_per_month,
    months: invoice.months,
    seatCharge,
    platformFee,
    expected,
    invoiced: invoice.amount,
    matches: Math.abs(expected - invoice.amount) < 0.01,
    term: `${c.term_start} to ${c.term_end}`,
    change: c.change_type ?? "",
  };
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** A number only counts if the customer actually wrote it. */
const written = (n: number, text: string) => n > 0 && (new RegExp(`(^|[^0-9.])${n}([^0-9]|$)`).test(text) || (n < WORDS.length && new RegExp(`\\b${WORDS[n]}\\b`, "i").test(text)));

/** Code, not the model, works out the money. */
export function workOut(read: BriefRead, a: Arithmetic, amount: number, ticketText: string): Pick<Brief, "credit" | "corrected" | "creditHow" | "atStake"> {
  const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  const done = (credit: number, how: string) => ({ credit: round(credit), corrected: round(amount - credit), creditHow: how, atStake: round(credit) });
  if (a) {
    if (written(read.seats_claimed, ticketText) && read.seats_claimed < 5000) {
      const corrected = round(read.seats_claimed * a.price * a.months + a.platformFee);
      if (corrected < amount) {
        return done(amount - corrected, `${read.seats_claimed} seats at ${money(a.price)} for ${a.months} months${a.platformFee ? ` plus the ${money(a.platformFee)} platform fee` : ""} comes to ${money(corrected)}.`);
      }
    }
    if (written(read.seats_to_remove, ticketText) && read.seats_to_remove <= a.seats) {
      const credit = round(read.seats_to_remove * a.price * a.months);
      return done(credit, `${read.seats_to_remove} seats at ${money(a.price)} for ${a.months} months.`);
    }
    if (written(read.discount_percent, ticketText) && read.discount_percent > 0 && read.discount_percent <= 100) {
      const months = written(read.discount_months, ticketText) ? Math.min(read.discount_months, a.months) : a.months;
      const credit = round((amount / a.months) * months * (read.discount_percent / 100));
      return done(credit, `${read.discount_percent}% off ${months === a.months ? "this invoice" : `${months} of the ${a.months} months billed`}.`);
    }
  }
  if (read.asks_for === "void_invoice" || read.basis === "plan_or_period_change") {
    return { credit: null, corrected: null, creditHow: "The customer wants the invoice withdrawn or replaced, so the whole amount is in question.", atStake: amount };
  }
  return {
    credit: null,
    corrected: null,
    creditHow: "The records hold the invoice total and the contract, not the invoice's lines, taxes or fees, so the amount cannot be worked out here.",
    atStake: amount,
  };
}

export type Recurrence = { everyMonths: number; inTerm: number; termCredit: number; issued: number; issuedCredit: number; paid: number } | null;

/**
 * A credit worked out on one invoice understates the claim when the customer is billed more often than
 * once a term: the same error is on every invoice. Counts the invoices in the contract term and those
 * already issued for the same amount.
 */
export function recurrence(
  brief: Pick<Brief, "credit" | "arithmetic">,
  invoice: { invoice_id: string; amount: number },
  customerInvoices: { invoice_id: string; issue_date: string; amount: number; status: string }[],
): Recurrence {
  const a = brief.arithmetic;
  if (!a || brief.credit === null || brief.credit === undefined || brief.credit <= 0) return null;
  const [start, end] = a.term.split(" to ");
  if (!start || !end) return null;
  const termMonths = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 / 30.44);
  const inTerm = Math.round(termMonths / a.months);
  if (!(inTerm > 1)) return null;
  const same = customerInvoices.filter((i) => i.amount === invoice.amount && i.issue_date >= start && i.issue_date <= end);
  const issued = Math.max(same.length, 1);
  return {
    everyMonths: a.months,
    inTerm,
    termCredit: round(brief.credit * inTerm),
    issued,
    issuedCredit: round(brief.credit * issued),
    paid: same.filter((i) => i.status === "paid").length,
  };
}

export async function getDisputeRows(): Promise<DisputeRow[]> {
  const { data, error } = await db().from("disputes").select("*");
  if (error) throw new Error(error.message);
  return ((data ?? []) as DisputeRow[]).map((r) => ({ ...r, credit: r.credit === null ? null : Number(r.credit), corrected_amount: r.corrected_amount === null ? null : Number(r.corrected_amount) }));
}

/** Writes a brief for each disputed invoice that does not have a current one. Up to `limit` per call. */
export async function prepareBriefs(states: InvoiceState[], limit = 20) {
  const supa = db();
  const existing = new Map((await getDisputeRows()).map((r) => [r.invoice_id, r]));
  const todo = states
    .filter((s) => s.grp === "disputed")
    .filter((s) => {
      const row = existing.get(s.invoice_id);
      const ids = ((s.detail.ticket_ids as string[] | undefined) ?? []).join(",");
      return !row || row.brief_reader !== briefTag() || row.ticket_ids.join(",") !== ids;
    })
    .slice(0, limit);
  if (todo.length === 0) return { written: 0 };

  const customerIds = [...new Set(todo.map((s) => s.customer_id))];
  const contracts = await fetchAll<Record<string, unknown>>((from, to) =>
    supa.from("contracts").select("*").in("customer_id", customerIds).order("term_start").range(from, to),
  );
  const ticketIds = [...new Set(todo.flatMap((s) => (s.detail.ticket_ids as string[] | undefined) ?? []))];
  const { data: tickets, error: tErr } = await supa.from("tickets").select("ticket_id,created_at,subject,body,requester_name,status").in("ticket_id", ticketIds);
  if (tErr) throw new Error(tErr.message);
  const ticketById = new Map((tickets ?? []).map((t) => [t.ticket_id as string, t]));
  const { data: invoices, error: iErr } = await supa
    .from("invoices")
    .select("invoice_id,service_period_months")
    .in("invoice_id", todo.map((s) => s.invoice_id));
  if (iErr) throw new Error(iErr.message);
  const monthsById = new Map((invoices ?? []).map((i) => [i.invoice_id as string, Number(i.service_period_months ?? 12)]));

  let written = 0;
  const usage = { input_tokens: 0, output_tokens: 0 };
  const errors: string[] = [];
  const one = async (s: InvoiceState) => {
    const d = s.detail as Record<string, unknown>;
    const amount = Number(d.amount ?? 0);
    const months = monthsById.get(s.invoice_id) ?? 12;
    const mine = contracts
      .filter((c) => c.customer_id === s.customer_id)
      .map((c) => ({
        customer_id: String(c.customer_id),
        term_start: String(c.term_start),
        term_end: String(c.term_end),
        plan: (c.plan as string | null) ?? null,
        seats: Number(c.seats ?? 0),
        price_per_seat_per_month: Number(c.price_per_seat_per_month ?? 0),
        platform_fee: Number(c.platform_fee ?? 0),
        arr: Number(c.arr ?? 0),
        change_type: (c.change_type as string | null) ?? null,
      }));
    const a = arithmeticFor(mine, { issue_date: String(d.issue_date), amount, months });
    const ids = (d.ticket_ids as string[] | undefined) ?? [];
    const ticketText = ids
      .map((id) => {
        const t = ticketById.get(id);
        return t ? `<ticket id="${id}" opened="${String(t.created_at).slice(0, 10)}" from="${t.requester_name ?? ""}">\nSubject: ${t.subject ?? ""}\n${t.body ?? ""}\n</ticket>` : "";
      })
      .join("\n\n");
    const facts = [
      `Invoice ${s.invoice_id}: total $${amount}, issued ${d.issue_date}, due ${d.due_date}, covers ${months} month(s), type ${d.invoice_type}.`,
      a
        ? `Contract in force (${a.term}, ${a.change}): plan ${a.plan}, ${a.seats} seats at $${a.price} per seat per month, platform fee $${a.platformFee} for this period. Contract arithmetic for this invoice: $${a.expected}. ${a.matches ? "The invoice total equals this." : `The invoice total differs by $${round(amount - a.expected)}.`}`
        : "No contract record found for this customer.",
      "Line items, taxes and one-off fees on the invoice: not held in finance's records.",
      d.carried_from
        ? `The tickets dispute invoice ${d.carried_from}, not this one. This is a later invoice from the same customer for exactly the same amount, held because the same charge is in question. Describe the claim as it applies to this invoice.`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    const { read, usage: u } = await readForBrief({ tickets: ticketText, facts });
    usage.input_tokens += u.input_tokens;
    usage.output_tokens += u.output_tokens;
    const brief: Brief = { ...read, to_check: (read.to_check ?? []).slice(0, 4), arithmetic: a, ...workOut(read, a, amount, ticketText) };
    const row = existing.get(s.invoice_id);
    const up = await supa
      .from("disputes")
      .upsert({ invoice_id: s.invoice_id, ticket_ids: ids, brief, brief_reader: briefTag(), status: row?.status ?? "to_decide" }, { onConflict: "invoice_id" });
    if (up.error) throw new Error(up.error.message);
    written += 1;
  };
  for (let i = 0; i < todo.length; i += 6) {
    const settled = await Promise.allSettled(todo.slice(i, i + 6).map(one));
    for (const r of settled) if (r.status === "rejected") errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
  }
  await supa.from("events").insert({ action: "dispute_briefs_written", detail: { reader: briefTag(), written, ...usage, errors: errors.slice(0, 3) } });
  return { written, errors };
}

/** Three working days from a start time. */
export function clockDeadline(startIso: string, workingDays: number): Date {
  const d = new Date(startIso);
  let left = workingDays;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d;
}

export function disputeCounts(states: InvoiceState[], rows: DisputeRow[], settings: Settings) {
  const byId = new Map(rows.map((r) => [r.invoice_id, r]));
  const open = states.filter((s) => s.grp === "disputed");
  const now = Date.now();
  let toDecide = 0;
  let toApprove = 0;
  let toReissue = 0;
  let pastClock = 0;
  let notSent = 0;
  for (const s of open) {
    const r = byId.get(s.invoice_id);
    const status = r?.status ?? "to_decide";
    if (status === "to_approve") toApprove += 1;
    else if (status === "to_reissue") toReissue += 1;
    else toDecide += 1;
    if (status === "to_decide") {
      if (!r?.sent_to_owner_at) notSent += 1;
      else if (clockDeadline(r.sent_to_owner_at, settings.dispute_clock_days).getTime() < now) pastClock += 1;
    }
  }
  return {
    toDecide,
    toApprove,
    toReissue,
    pastClock,
    notSent,
    corrected: rows.filter((r) => r.status === "corrected").length,
    stands: rows.filter((r) => r.status === "stands").length,
  };
}

/** True when a deadline has gone by. Kept here so pages do not read the clock while rendering. */
export const isPast = (deadline: Date | null) => deadline !== null && deadline.getTime() < Date.now();
