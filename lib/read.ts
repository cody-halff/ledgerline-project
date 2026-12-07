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
