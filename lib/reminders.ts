import { db } from "./db";
import { buildDraft, isCardStage, type Draft } from "./templates";
import type { InvoiceState, Settings } from "./types";

export type ReminderRow = {
  invoice_id: string;
  stage: string;
  status: "sent" | "skipped";
  to_name: string | null;
  to_email: string | null;
  subject: string;
  body: string;
  edited: boolean;
  tone: { ok: boolean; concerns: { quote: string; why: string }[] } | null;
  sent_at: string;
  delivery?: "own_mail" | "tool" | "tool_test" | "before_tool";
  delivered_to?: string | null;
  automatic?: boolean;
  skip_reason?: string | null;
};

/**
 * Invoices a message is due on today: clear to chase or needing a person, at a stage that has a template,
 * and failed cards that are due a card notice.
 */
export function dueDrafts(states: InvoiceState[], settings: Settings): { state: InvoiceState; draft: Draft }[] {
  return states
    .filter((s) => s.grp === "clear_to_chase" || s.grp === "needs_person" || s.grp === "failed_card")
    .flatMap((state) => {
      const draft = buildDraft(state, settings);
      return draft ? [{ state, draft }] : [];
    });
}

export async function getReminderRows(): Promise<ReminderRow[]> {
  const { data, error } = await db().from("reminders").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []) as ReminderRow[];
}

export type Classified = {
  state: InvoiceState;
  draft: Draft;
  status: "to_send" | "sent" | "skipped" | "waiting";
  row: ReminderRow | null;
  /** The most recent reminder on this invoice at any stage. */
  last: ReminderRow | null;
  /** For a waiting reminder: the first day it may go. */
  notBefore: string | null;
};

const dayOf = (iso: string) => iso.slice(0, 10);
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Puts each due reminder in its place: already sent at this stage, skipped, inside the minimum gap
 * since the last reminder on the invoice (waiting), or to send.
 */
export function classify(due: { state: InvoiceState; draft: Draft }[], rows: ReminderRow[], settings: Settings): Classified[] {
  const byKey = new Map(rows.map((r) => [`${r.invoice_id}|${r.stage}`, r]));
  const lastByInvoice = new Map<string, ReminderRow>();
  for (const r of rows.filter((x) => x.status === "sent")) {
    const cur = lastByInvoice.get(r.invoice_id);
    if (!cur || r.sent_at > cur.sent_at) lastByInvoice.set(r.invoice_id, r);
  }
  return due.map(({ state, draft }) => {
    const row = byKey.get(`${draft.invoice_id}|${draft.stage}`) ?? null;
    const last = lastByInvoice.get(draft.invoice_id) ?? null;
    if (row) return { state, draft, status: row.status === "sent" ? "sent" : "skipped", row, last, notBefore: null };
    if (last) {
      // Reminders sent from the demo carry today's real date, which is after the books date: count those as just sent.
      const sentDay = dayOf(last.sent_at) > settings.as_of ? settings.as_of : dayOf(last.sent_at);
      const notBefore = addDaysIso(sentDay, settings.min_days_between_reminders);
      if (notBefore > settings.as_of) return { state, draft, status: "waiting", row: null, last, notBefore };
    }
    return { state, draft, status: "to_send", row: null, last, notBefore: null };
  });
}

/** How many reminders are still to send, and how the sent ones went. */
export function reminderCounts(due: { state: InvoiceState; draft: Draft }[], rows: ReminderRow[], settings: Settings) {
  const all = classify(due, rows, settings);
  const sent = rows.filter((r) => r.status === "sent" && r.delivery !== "before_tool");
  // A failed-card notice cannot be sent until its wording is approved, so until then it is not work to do.
  const blocked = (c: Classified) => isCardStage(c.draft.stage) && settings.card_notice_approved !== "yes";
  return {
    toSend: all.filter((c) => c.status === "to_send" && !blocked(c)).length,
    cardNotices: all.filter((c) => c.status === "to_send" && isCardStage(c.draft.stage)).length,
    cardAwaitingApproval: all.filter((c) => c.status === "to_send" && blocked(c)).length,
    waiting: all.filter((c) => c.status === "waiting").length,
    sent: sent.length,
    edited: sent.filter((r) => r.edited).length,
    skipped: rows.filter((r) => r.status === "skipped").length,
    beforeTool: rows.filter((r) => r.delivery === "before_tool").length,
  };
}

export type Readiness = { reviewed: number; edited: number; editRate: number | null; stoppedForMiss: number; workingDays: number; ready: boolean; unmet: string[] };

/** Reasons for not sending that mean the tool should have held the reminder itself. */
export const MISS_REASONS = ["already_paid", "dispute_or_complaint"];

function workingDaysSince(iso: string): number {
  let n = 0;
  const d = new Date(iso);
  const end = Date.now();
  while (d.getTime() < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6 && d.getTime() <= end) n += 1;
  }
  return n;
}

/** Whether a stage has earned sending without review: enough reviewed sends, over enough days, rarely edited, and no misses. */
export function stageReadiness(
  stage: string,
  rows: ReminderRow[],
  settings: Settings,
  context: { spotMisses: number; historyLoaded: boolean; feedFresh: boolean },
): Readiness {
  const mine = rows.filter((r) => r.stage === stage && r.delivery !== "before_tool");
  const reviewedRows = mine.filter((r) => r.status === "sent" && !r.automatic);
  const reviewed = reviewedRows.length;
  const edited = reviewedRows.filter((r) => r.edited).length;
  const editRate = reviewed ? (edited / reviewed) * 100 : null;
  const stoppedForMiss = mine.filter((r) => r.status === "skipped" && MISS_REASONS.includes(r.skip_reason ?? "")).length;
  const first = reviewedRows.reduce<string | null>((a, r) => (!a || r.sent_at < a ? r.sent_at : a), null);
  const workingDays = first ? workingDaysSince(first) : 0;
  const unmet: string[] = [];
  if (reviewed < settings.auto_min_reviewed_sends) unmet.push(`${reviewed} of ${settings.auto_min_reviewed_sends} reviewed sends`);
  if (workingDays < settings.auto_min_working_days) unmet.push(`${workingDays} of ${settings.auto_min_working_days} working days`);
  if (editRate !== null && editRate > settings.auto_max_edit_rate_pct) unmet.push(`${Math.round(editRate)}% edited, limit ${settings.auto_max_edit_rate_pct}%`);
  if (stoppedForMiss > 0) unmet.push(`${stoppedForMiss} stopped because the tool missed a payment or dispute`);
  if (context.spotMisses > 0) unmet.push(`${context.spotMisses} missed in the reader spot check`);
  if (!context.historyLoaded) unmet.push("earlier reminders not loaded");
  if (!context.feedFresh) unmet.push("bank file not up to date");
  return { reviewed, edited, editRate, stoppedForMiss, workingDays, ready: unmet.length === 0, unmet };
}
