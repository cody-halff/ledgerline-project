import { db } from "./db";
import { emailStatus, sendEmail } from "./email";
import { getLatestRun, getStates } from "./read";
import { classify, dueDrafts, getReminderRows } from "./reminders";
import { getSettings } from "./run";

/**
 * Sends every reminder whose stage is set to automatic: unedited template wording only.
 * The gates are checked again at the moment of sending, whatever the sort said earlier.
 * `respectWait` is on for the daily run: a reminder must have sat in the queue for the waiting
 * time first, so a person has had the chance to take it out. A person pressing the button skips the wait.
 */
export async function sendAutomaticBatch(options: { respectWait: boolean; actor: string }) {
  const supa = db();
  const [settings, states, run] = await Promise.all([getSettings(), getStates(), getLatestRun()]);
  if (!run) throw new Error("Nothing has been sorted yet.");
  if (settings.auto_send_stages.length === 0) return { sent: 0, queued: 0, waiting: 0, stopped: null as string | null };
  if (!emailStatus(settings.email_mode).ready) throw new Error("No email service is connected, so nothing sends on its own.");
  if (run.feed_date === null || run.feed_date < run.as_of) throw new Error("Held: the bank file is not up to date, so nothing sends on its own.");
  if (run.summary.reader?.stale) throw new Error("Held: some tickets are waiting to be re-read. Refresh first.");
  const unplaced = run.summary.unplaced?.count ?? 0;
  if (unplaced > 0) {
    throw new Error(
      `Held: ${unplaced} receipt${unplaced === 1 ? " has" : "s have"} arrived that the tool cannot place with any customer. Someone has paid, so nothing sends on its own until a person applies or rules out each one.`,
    );
  }
  if (!settings.reminder_history_through) {
    throw new Error("Held: no record of reminders sent before the tool has been loaded, so nothing sends on its own.");
  }

  // Only reminders that are neither sent, skipped nor inside the minimum gap since the last one.
  const due = classify(dueDrafts(states, settings), await getReminderRows(), settings).filter((c) => c.status === "to_send");
  const { data: queue, error: qErr } = await supa.from("reminder_queue").select("invoice_id,stage,first_seen_at");
  if (qErr) throw new Error(qErr.message);
  const firstSeen = new Map((queue ?? []).map((q) => [`${q.invoice_id}|${q.stage}`, Date.parse(q.first_seen_at as string)]));
  const cutoff = Date.now() - settings.auto_send_wait_hours * 3_600_000;

  const qualifying = due.filter(
    ({ state, draft }) =>
      state.grp === "clear_to_chase" &&
      state.detail.auto_send === true &&
      !state.top_account &&
      Boolean(draft.to_email) &&
      !draft.caution,
  );
  const batch = options.respectWait
    ? qualifying.filter(({ draft }) => (firstSeen.get(`${draft.invoice_id}|${draft.stage}`) ?? Infinity) <= cutoff)
    : qualifying;

  const stamp = new Date().toISOString().slice(0, 16);
  let sent = 0;
  let stopped: string | null = null;
  for (const { state, draft } of batch) {
    try {
      const r = await sendEmail({
        to: draft.to_email as string,
        subject: draft.subject,
        body: draft.body,
        key: `reminder-${draft.invoice_id}-${draft.stage}-${stamp}`,
        mode: settings.email_mode,
      });
      const up = await supa.from("reminders").upsert(
        {
          invoice_id: draft.invoice_id,
          stage: draft.stage,
          status: "sent",
          to_name: draft.to_name,
          to_email: draft.to_email,
          subject: draft.subject,
          body: draft.body,
          edited: false,
          sent_by: "Tool",
          delivery: r.redirected ? "tool_test" : "tool",
          provider_id: r.id,
          delivered_to: r.deliveredTo,
          automatic: true,
          sent_at: new Date().toISOString(),
        },
        { onConflict: "invoice_id,stage" },
      );
      if (up.error) throw new Error(up.error.message);
      await supa.from("events").insert({
        invoice_id: draft.invoice_id,
        customer_id: state.customer_id,
        actor: options.actor,
        action: "reminder_sent_automatically",
        detail: { stage: draft.stage, to: draft.to_email, delivered_to: r.deliveredTo, redirected: r.redirected, provider_id: r.id },
      });
      sent += 1;
      await new Promise((resolve) => setTimeout(resolve, 600));
    } catch (e) {
      stopped = e instanceof Error ? e.message : String(e);
      break;
    }
  }
  if (sent === 0 && stopped) throw new Error(stopped);
  return { sent, queued: batch.length, waiting: qualifying.length - batch.length, stopped };
}
