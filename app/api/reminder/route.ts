import { checkTone } from "@/lib/ai/tone";
import { sendAutomaticBatch } from "@/lib/batch";
import { sendEmail } from "@/lib/email";
import { db } from "@/lib/db";
import { getLatestRun, getStates } from "@/lib/read";
import { dueDrafts, getReminderRows, reminderCounts } from "@/lib/reminders";
import { executeRun, getSettings } from "@/lib/run";
import { SETTING_META } from "@/lib/settings";
import { CARD_TEMPLATES, cardTemplate, cardWordingProblems, isCardStage, longDate, type CardStage } from "@/lib/templates";
import type { Settings } from "@/lib/types";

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
 *   approve_card_wording / withdraw_card_wording - the VP Finance approves the failed-card wording, or takes that back.
 *   save_card_wording / reset_card_wording - the VP Finance edits that wording, or goes back to the tool's draft. Both withdraw approval.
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
      reason?: string;
      wording?: Partial<Record<CardStage, { subject?: string; body?: string }>>;
    };
    const action = String(body.action ?? "");
    const invoiceId = String(body.invoice_id ?? "");
    if (!["check", "sent", "skipped", "undo", "send", "send_batch", "approve_card_wording", "withdraw_card_wording", "save_card_wording", "reset_card_wording"].includes(action)) throw new Error("Unknown action.");
    const supa = db();
    if (action === "save_card_wording" || action === "reset_card_wording") {
      // The VP Finance edits the failed-card wording. Any change withdraws the approval: what was approved is no longer what would go out.
      const wording: Settings["card_wording"] = {};
      if (action === "save_card_wording") {
        for (const stage of Object.keys(CARD_TEMPLATES) as CardStage[]) {
          const w = body.wording?.[stage];
          if (!w) continue;
          const clean = { subject: String(w.subject ?? "").trim().slice(0, 200), body: String(w.body ?? "").replace(/\r\n/g, "\n").trim().slice(0, 4000) };
          const problems = cardWordingProblems(clean);
          if (problems.length) throw new Error(`${CARD_TEMPLATES[stage].name.replace(" (draft wording)", "")}: ${problems[0]}`);
          // Unchanged from the tool's draft: store nothing, so it still reads as the draft.
          if (clean.subject !== CARD_TEMPLATES[stage].subject || clean.body !== CARD_TEMPLATES[stage].body) wording[stage] = clean;
        }
      }
      const up = await supa.from("settings").upsert([
        { key: "card_wording", value: wording, label: SETTING_META.card_wording.label, description: SETTING_META.card_wording.description },
        { key: "card_notice_approved", value: "no", label: SETTING_META.card_notice_approved.label, description: SETTING_META.card_notice_approved.description },
      ]);
      if (up.error) throw new Error(up.error.message);
      await supa.from("events").insert({
        actor: "VP Finance",
        action: action === "save_card_wording" ? "card_wording_edited" : "card_wording_reset",
        detail: { wording, approval: "withdrawn until the new wording is approved" },
      });
      await executeRun();
      return Response.json({ ok: true, edited: Object.keys(wording) });
    }
    if (action === "approve_card_wording" || action === "withdraw_card_wording") {
      // The failed-card notice is the tool's own draft, so the VP Finance approves the wording before any goes out.
      const value = action === "approve_card_wording" ? "yes" : "no";
      const settingsNow = await getSettings();
      const up = await supa
        .from("settings")
        .upsert({ key: "card_notice_approved", value, label: SETTING_META.card_notice_approved.label, description: SETTING_META.card_notice_approved.description });
      if (up.error) throw new Error(up.error.message);
      await supa.from("events").insert({
        actor: "VP Finance",
        action: value === "yes" ? "card_wording_approved" : "card_wording_approval_withdrawn",
        detail: { wording: (Object.keys(CARD_TEMPLATES) as CardStage[]).map((st) => cardTemplate(st, settingsNow)).map((t) => ({ name: t.name, subject: t.subject, body: t.body, edited: t.edited })) },
      });
      await executeRun();
      return Response.json({ ok: true, approved: value === "yes" });
    }
    const [settings, states] = await Promise.all([getSettings(), getStates()]);
    const due = dueDrafts(states, settings);
    const finish = async (extra: Record<string, unknown> = {}) => {
      // Keep the sidebar count in step without re-sorting everything.
      const latest = await getLatestRun();
      const counts = reminderCounts(due, await getReminderRows(), settings);
      if (latest) await supa.from("runs").update({ summary: { ...latest.summary, reminders: counts } }).eq("id", latest.id);
      return Response.json({ ok: true, reminders: counts, ...extra });
    };

    if (action === "send_batch") {
      // A person pressed the button, so the one-day wait that the daily run observes does not apply.
      const r = await sendAutomaticBatch({ respectWait: false, actor: "AR Specialist" });
      return finish({ sent: r.sent, queued: r.queued, stopped: r.stopped });
    }
    const found = due.find((d) => d.draft.invoice_id === invoiceId);
    if (!found) throw new Error(`No reminder is due on ${invoiceId}. It may have been paid, disputed or put on hold since the page loaded.`);
    const { draft, state } = found;
    if (isCardStage(draft.stage) && (action === "send" || action === "sent") && settings.card_notice_approved !== "yes") {
      throw new Error("The failed-card wording has not been approved by the VP Finance yet, so this notice cannot go out.");
    }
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
        mode: settings.email_mode,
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
          skip_reason: action === "skipped" ? String(body.reason ?? "other").slice(0, 40) : null,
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
      detail: { stage: draft.stage, to: draft.to_email, edited, reason: action === "skipped" ? (body.reason ?? "other") : undefined },
    });

    return finish();
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
