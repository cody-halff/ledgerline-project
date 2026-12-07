import { checkTone } from "@/lib/ai/tone";
import { db } from "@/lib/db";
import { getLatestRun, getStates } from "@/lib/read";
import { dueDrafts, getReminderRows, reminderCounts } from "@/lib/reminders";
import { getSettings } from "@/lib/run";
import { longDate } from "@/lib/templates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * Actions on one reminder draft.
 *   check   - an edited draft is checked for threats, promises and wrong facts before it goes to the mail program.
 *   sent    - the employee has sent it from their own mail; the final wording is kept.
 *   skipped - the employee decided not to send this one.
 *   undo    - clears a sent or skipped mark.
 * The tool never sends email itself.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { action?: string; invoice_id?: string; subject?: string; body?: string; tone?: unknown };
    const action = String(body.action ?? "");
    const invoiceId = String(body.invoice_id ?? "");
    if (!["check", "sent", "skipped", "undo"].includes(action)) throw new Error("Unknown action.");
    const supa = db();
    const [settings, states] = await Promise.all([getSettings(), getStates()]);
    const due = dueDrafts(states, settings);
    const found = due.find((d) => d.draft.invoice_id === invoiceId);
    if (!found) throw new Error(`No reminder is due on ${invoiceId}. It may have been paid, disputed or put on hold since the page loaded.`);
    const { draft, state } = found;
    const subject = String(body.subject ?? draft.subject).slice(0, 300);
    const text = String(body.body ?? draft.body).slice(0, 6000);
    const edited = !same(subject, draft.subject) || !same(text, draft.body);

    if (action === "check") {
      if (!edited) return Response.json({ ok: true, edited: false, tone: { ok: true, concerns: [] } });
      const d = state.detail as Record<string, unknown>;
      const tone = await checkTone({
        facts: `Invoice ${state.invoice_id} for ${draft.amount_text}, due ${longDate(String(d.due_date ?? ""))}, ${state.days_past_due} days past due at ${settings.as_of}. Customer: ${d.customer_name}. Recipient: ${draft.to_name ?? "unknown"}. Earlier reminders on record for this invoice: none.`,
        templateSubject: draft.subject,
        templateBody: draft.body,
        subject,
        body: text,
      });
      await supa.from("events").insert({
        invoice_id: invoiceId,
        action: "reminder_edit_checked",
        detail: { ok: tone.ok, concerns: tone.concerns, ...tone.usage },
      });
      return Response.json({ ok: true, edited: true, tone: { ok: tone.ok, concerns: tone.concerns } });
    }

    if (action === "undo") {
      const del = await supa.from("reminders").delete().eq("invoice_id", invoiceId).eq("stage", draft.stage);
      if (del.error) throw new Error(del.error.message);
    } else {
      if (action === "sent" && !draft.to_email) throw new Error("There is no current billing contact to send this to.");
      const up = await supa.from("reminders").upsert(
        {
          invoice_id: invoiceId,
          stage: draft.stage,
          status: action,
          to_name: draft.to_name,
          to_email: draft.to_email,
          subject,
          body: text,
          edited,
          tone: body.tone ?? null,
          sent_at: new Date().toISOString(),
        },
        { onConflict: "invoice_id,stage" },
      );
      if (up.error) throw new Error(up.error.message);
    }
    await supa.from("events").insert({
      invoice_id: invoiceId,
      customer_id: state.customer_id,
      actor: "AR Specialist",
      action: action === "sent" ? "reminder_marked_sent" : action === "skipped" ? "reminder_skipped" : "reminder_mark_undone",
      detail: { stage: draft.stage, to: draft.to_email, edited },
    });

    // Keep the sidebar count in step without re-sorting everything.
    const run = await getLatestRun();
    const counts = reminderCounts(due, await getReminderRows());
    if (run) await supa.from("runs").update({ summary: { ...run.summary, reminders: counts } }).eq("id", run.id);
    return Response.json({ ok: true, reminders: counts });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
