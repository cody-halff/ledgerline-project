import { db, fetchAll } from "./db";
import type { GroupTotals } from "./engine/summary";
import type { InvoiceState } from "./types";

export type RunSummary = {
  open: number;
  openAmount: number;
  overdue: number;
  overdueAmount: number;
  overdueCustomers: number;
  groups: GroupTotals;
  autoSend: number;
  personRead: number;
  toApprove: number;
  unappliedPayments: number;
  unappliedAmount: number;
  topAccounts: number;
  topAccountThreshold: number;
  ticketsRead: number;
  ruleReads: number;
  aiReads: number;
  readComparison?: { both: string[]; aiOnly: string[]; ruleOnly: string[] };
  reader?: { tag: string; stale: number };
  personOnly?: { thisWeek: number; alertAt: number };
  history?: { month: string; overdue: number; invoices: number }[];
  /** Card invoices written off unpaid, by the year in which they reached the write-off age. */
  writeoffs?: { lastYear: { invoices: number; amount: number }; yearBefore: { invoices: number; amount: number } };
  /** Reminders a week over the last 12 months, counted from the ledger: invoices still unpaid at each stage. */
  volumes?: { courtesy: number; first: number; second: number; final: number; personOnly: number; cardFailures: number; receipts: number };
  disputes?: { toDecide: number; toApprove: number; toReissue: number; pastClock: number; notSent: number; corrected: number; stands: number };
  reminders?: { toSend: number; cardNotices?: number; cardAwaitingApproval?: number; waiting?: number; sent: number; edited: number; skipped: number; beforeTool?: number };
  review?: { threshold: number; toReview: number; toReviewAmount: number; confirmed: number; rejected: number; passAgreed?: number; passMissed?: number; readTwice?: number; disagreed?: number; disagreedHolding?: number };
  unplaced?: { count: number; amount: number; ids: string[] };
  topAccountSentUnread: number;
};

export type LatestRun = {
  id: number;
  started_at: string;
  finished_at: string | null;
  as_of: string;
  feed_date: string | null;
  summary: RunSummary;
};

export async function getLatestRun(): Promise<LatestRun | null> {
  const { data, error } = await db()
    .from("runs")
    .select("*")
    .not("finished_at", "is", null)
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return (data?.[0] as LatestRun | undefined) ?? null;
}

export async function getStates(): Promise<InvoiceState[]> {
  return fetchAll<InvoiceState>((from, to) =>
    db().from("invoice_state").select("*").order("days_past_due", { ascending: false }).range(from, to),
  );
}

type Raw = Record<string, unknown>;

export async function getTable(table: string, order: string, columns = "*"): Promise<Raw[]> {
  return fetchAll<Raw>((from, to) => db().from(table).select(columns).order(order).range(from, to) as never);
}

export async function getOpenInvoices(): Promise<Raw[]> {
  return fetchAll<Raw>((from, to) =>
    db()
      .from("invoices")
      .select("*")
      .in("status", ["open", "overdue", "payment_failed"])
      .order("invoice_id")
      .range(from, to),
  );
}

export async function getUnappliedPayments(): Promise<Raw[]> {
  return fetchAll<Raw>((from, to) =>
    db().from("payments").select("*").is("invoice_id", null).order("payment_id").range(from, to),
  );
}

export async function getTicketsByIds(ids: string[]): Promise<Raw[]> {
  if (ids.length === 0) return [];
  const out: Raw[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db()
      .from("tickets")
      .select("*")
      .in("ticket_id", ids.slice(i, i + 150));
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Raw[]));
  }
  return out;
}

export async function getTicketsForCustomers(customerIds: string[]): Promise<Raw[]> {
  if (customerIds.length === 0) return [];
  return fetchAll<Raw>((from, to) =>
    db().from("tickets").select("*").in("customer_id", customerIds).order("created_at", { ascending: false }).range(from, to),
  );
}
