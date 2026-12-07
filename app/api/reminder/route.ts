import { checkTone } from "@/lib/ai/tone";
import { sendEmail } from "@/lib/email";
import { db } from "@/lib/db";
import { getLatestRun, getStates } from "@/lib/read";
import { dueDrafts, getReminderRows, reminderCounts } from "@/lib/reminders";
import { getSettings } from "@/lib/run";
import { longDate } from "@/lib/templates";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * Actions on one reminder draft.
 *   check   - an edited draft is checked for threats, promises and wrong facts before it goes to the mail program.
 *   sent    - the employee has sent it from their own mail; the final wording is kept.
 *   skipped - the employee decided not to send this one.
 *   undo    - clears a sent or skipped mark.
 *   send    - the tool sends this one draft through the email service. Edited wording is checked first.
 *   send_batch - the tool sends every reminder whose stage is set to automatic, template wording only.
 * While the email service is in test mode, every message goes to the test inbox (see lib/email.ts).
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: string;
      invoice_id?: string;
      subject?: string;
      body?: string;
      tone?: unknown;
      force?: boolean;
    };
    const action = String(body.action ?? "");
    const invoiceId = String(body.invoice_id ?? "");
    if (!["check", "sent", "skipped", "undo", "send", "send_batch"].includes(action)) throw new Error("Unknown action.");
    const supa = db();
    const [settings, states] = await Promise.all([getSettings(), getStates()]);
    const due = dueDrafts(states, settings);
    const finish = async (extra: Record<string, unknown> = {}) => {
      // Keep the sidebar count in step without re-sorting everything.
      const latest = await getLatestRun();
      const counts = reminderCounts(due, await getReminderRows());
      if (latest) await supa.from("runs").update({ summary: { ...latest.summary, reminders: counts } }).eq("id", latest.id);
      return Response.json({ ok: true, reminders: counts, ...extra });
    };

    if (action === "send_batch") {
      const run = await getLatestRun();
      if (!run) throw new Error("Nothing has been sorted yet.");
      // The same gates as the sort, checked again at the moment of sending.
      if (run.feed_date === null || run.feed_date < run.as_of) throw new Error("Held: the bank file is not up to date, so nothing sends on its own.");
      if (run.summary.reader?.stale) throw new Error("Held: some tickets are waiting to be re-read. Refresh first.");
      const done = new Set((await getReminderRows()).map((r) => `${r.invoice_id}|${r.stage}`));
      const batch = due.filter(
        ({ state, draft }) =>
          state.grp === "clear_to_chase" &&
          state.detail.auto_send === true &&
          !state.top_account &&
          Boolean(draft.to_email) &&
          !draft.caution &&
          !done.has(`${draft.invoice_id}|${draft.stage}`),
      );
      const stamp = new Date().toISOString().slice(0, 16);
      let sent = 0;
      let failure: string | null = null;
      for (const { state, draft } of batch) {
        try {
          const r = await sendEmail({ to: draft.to_email as string, subject: draft.subject, body: draft.body, key: `reminder-${draft.invoice_id}-${draft.stage}-${stamp}` });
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
            actor: "tool",
            action: "reminder_sent_automatically",
            detail: { stage: draft.stage, to: draft.to_email, delivered_to: r.deliveredTo, redirected: r.redirected, provider_id: r.id },
          });
          sent += 1;
          await new Promise((resolve) => setTimeout(resolve, 600));
        } catch (e) {
          failure = e instanceof Error ? e.message : String(e);
          break;
        }
      }
      if (sent === 0 && failure) throw new Error(failure);
      return finish({ sent, queued: batch.length, stopped: failure });
    }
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

    if (action === "send") {
      if (!draft.to_email) throw new Error("There is no current billing contact to send this to.");
      let tone: { ok: boolean; concerns: { quote: string; why: string }[] } = { ok: true, concerns: [] };
      if (edited) {
        const d = state.detail as Record<string, unknown>;
        const checked = await checkTone({
          facts: `Invoice ${state.invoice_id} for ${draft.amount_text}, due ${longDate(String(d.due_date ?? ""))}, ${state.days_past_due} days past due at ${settings.as_of}. Customer: ${d.customer_name}. Recipient: ${draft.to_name ?? "unknown"}. Earlier reminders on record for this invoice: none.`,
          templateSubject: draft.subject,
          templateBody: draft.body,
          subject,
          body: text,
        });
        tone = { ok: checked.ok, concerns: checked.concerns };
        // A flagged edit goes back to the person. It only sends if they say so having seen the concerns.
        if (!tone.ok && !body.force) return Response.json({ ok: true, sent: false, tone });
      }
      const r = await sendEmail({
        to: draft.to_email,
        subject,
        body: text,
        key: `reminder-${draft.invoice_id}-${draft.stage}-${new Date().toISOString().slice(0, 16)}`,
      });
      const up = await supa.from("reminders").upsert(
        {
          invoice_id: invoiceId,
          stage: draft.stage,
          status: "sent",
          to_name: draft.to_name,
          to_email: draft.to_email,
          subject,
          body: text,
          edited,
          tone,
          delivery: r.redirected ? "tool_test" : "tool",
          provider_id: r.id,
          delivered_to: r.deliveredTo,
          automatic: false,
          sent_at: new Date().toISOString(),
        },
        { onConflict: "invoice_id,stage" },
      );
      if (up.error) throw new Error(up.error.message);
      await supa.from("events").insert({
        invoice_id: invoiceId,
        customer_id: state.customer_id,
        actor: "AR Specialist",
        action: "reminder_sent_from_tool",
        detail: { stage: draft.stage, to: draft.to_email, delivered_to: r.deliveredTo, redirected: r.redirected, edited, sent_despite_concerns: !tone.ok, provider_id: r.id },
      });
      return finish({ sent: true, tone, delivered_to: r.deliveredTo, redirected: r.redirected });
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

    return finish();
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
