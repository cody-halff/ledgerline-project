import { db } from "./db";
import { buildDraft, type Draft } from "./templates";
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
  delivery?: "own_mail" | "tool" | "tool_test";
  delivered_to?: string | null;
  automatic?: boolean;
};

/** Invoices a reminder is due on today: clear to chase or needing a person, at a stage that has a template. */
export function dueDrafts(states: InvoiceState[], settings: Settings): { state: InvoiceState; draft: Draft }[] {
  return states
    .filter((s) => s.grp === "clear_to_chase" || s.grp === "needs_person")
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

/** How many reminders are still to send, and how the sent ones went. */
export function reminderCounts(due: { draft: Draft }[], rows: ReminderRow[]) {
  const done = new Map(rows.map((r) => [`${r.invoice_id}|${r.stage}`, r]));
  const dueNow = due.filter((d) => !done.has(`${d.draft.invoice_id}|${d.draft.stage}`));
  const sent = rows.filter((r) => r.status === "sent");
  return { toSend: dueNow.length, sent: sent.length, edited: sent.filter((r) => r.edited).length, skipped: rows.length - sent.length };
}
