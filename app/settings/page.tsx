import Link from "next/link";
import { RunNowButton, SettingsForm, type SettingField } from "@/components/SettingsForm";
import { Shell } from "@/components/Shell";
import { db } from "@/lib/db";
import { emailStatus } from "@/lib/email";
import { getLatestRun } from "@/lib/read";
import { getSettings } from "@/lib/run";
import { SETTING_META } from "@/lib/settings";

export const dynamic = "force-dynamic";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" }) + " Central" : "Not yet";

export default async function SettingsPage() {
  const [run, settings] = await Promise.all([getLatestRun(), getSettings()]);
  const { data: lastDaily } = await db().from("events").select("at,action,detail").in("action", ["daily_run", "daily_run_skipped", "daily_run_failed"]).order("id", { ascending: false }).limit(1);
  const last = lastDaily?.[0];
  const email = emailStatus(settings.email_mode);
  const inbox = email.testInbox ? email.testInbox.replace(/^(.).*(@.*)$/, "$1…$2") : "not set";
  const meta = SETTING_META;

  const fields: SettingField[] = [
    {
      key: "daily_run",
      section: "Daily run",
      label: meta.daily_run.label,
      description: meta.daily_run.description,
      kind: "choice",
      value: settings.daily_run,
      options: [
        { value: "every_day", label: "Every day" },
        { value: "weekdays", label: "Weekdays only" },
        { value: "off", label: "Off" },
      ],
    },
    {
      key: "email_mode",
      section: "Email delivery",
      label: meta.email_mode.label,
      description: meta.email_mode.description,
      kind: "choice",
      value: settings.email_mode,
      options: [
        { value: "test", label: `Test: everything goes to ${inbox}` },
        {
          value: "live",
          label: "Live: goes to the billing contact",
          disabled: !email.sender,
          why: "no sender address is set. Verify Ledgerline's sending domain with the email service, then add the address as EMAIL_FROM in the hosting settings.",
        },
      ],
    },
    { key: "sender_name", section: "Email delivery", label: meta.sender_name.label, description: meta.sender_name.description, kind: "text", value: settings.sender_name },
    { key: "weekly_note_to", section: "Email delivery", label: meta.weekly_note_to.label, description: meta.weekly_note_to.description, kind: "text", value: settings.weekly_note_to },
    { key: "card_notice_after_days", section: "Checks and limits", label: meta.card_notice_after_days.label, description: meta.card_notice_after_days.description, kind: "number", value: String(settings.card_notice_after_days), unit: "days" },
    { key: "payment_link_base", section: "Email delivery", label: meta.payment_link_base.label, description: "The start of the pay link in each reminder; the invoice number is added to the end. The data room has no real one, so this is a placeholder and live delivery is refused until it is replaced.", kind: "text", value: settings.payment_link_base },
    {
      key: "auto_send_wait_hours",
      section: "Sending without review",
      label: meta.auto_send_wait_hours.label,
      description: meta.auto_send_wait_hours.description,
      kind: "number",
      value: String(settings.auto_send_wait_hours),
      unit: "hours",
    },
    ...(["auto_min_reviewed_sends", "auto_min_working_days", "auto_max_edit_rate_pct"] as const).map(
      (key): SettingField => ({
        key,
        section: "Sending without review",
        label: meta[key].label,
        description: meta[key].description,
        kind: "number",
        value: String(settings[key]),
        unit: key === "auto_min_reviewed_sends" ? "sends" : key === "auto_min_working_days" ? "days" : "percent",
      }),
    ),
    {
      key: "min_days_between_reminders",
      section: "Sending without review",
      label: meta.min_days_between_reminders.label,
      description: meta.min_days_between_reminders.description,
      kind: "number",
      value: String(settings.min_days_between_reminders),
      unit: "days",
    },
    {
      key: "reminder_history_through",
      section: "Sending without review",
      label: meta.reminder_history_through.label,
      description: meta.reminder_history_through.description,
      kind: "text",
      value: settings.reminder_history_through ?? "",
    },
    { key: "review_threshold", section: "Checks and limits", label: meta.review_threshold.label, description: meta.review_threshold.description, kind: "number", value: String(settings.review_threshold), unit: "dollars" },
    { key: "credit_approval_limit", section: "Checks and limits", label: meta.credit_approval_limit.label, description: meta.credit_approval_limit.description, kind: "number", value: String(settings.credit_approval_limit), unit: "dollars" },
    { key: "dispute_clock_days", section: "Checks and limits", label: meta.dispute_clock_days.label, description: meta.dispute_clock_days.description, kind: "number", value: String(settings.dispute_clock_days), unit: "working days" },
    { key: "top_account_count", section: "Checks and limits", label: meta.top_account_count.label, description: meta.top_account_count.description, kind: "number", value: String(settings.top_account_count), unit: "accounts" },
    { key: "escalate_after_days", section: "Checks and limits", label: meta.escalate_after_days.label, description: meta.escalate_after_days.description, kind: "number", value: String(settings.escalate_after_days), unit: "days" },
    { key: "person_only_alert_per_week", section: "Checks and limits", label: meta.person_only_alert_per_week.label, description: meta.person_only_alert_per_week.description, kind: "number", value: String(settings.person_only_alert_per_week), unit: "a week" },
    { key: "reply_minutes_assumed", section: "Checks and limits", label: meta.reply_minutes_assumed.label, description: meta.reply_minutes_assumed.description, kind: "number", value: String(settings.reply_minutes_assumed), unit: "minutes" },
    { key: "hold_lookback_days", section: "Checks and limits", label: meta.hold_lookback_days.label, description: meta.hold_lookback_days.description, kind: "number", value: String(settings.hold_lookback_days), unit: "days" },
  ];

  const autoStages = settings.auto_send_stages.length ? settings.auto_send_stages.map((s) => (s === "courtesy" ? "courtesy note" : "first reminder")).join(" and ") : "none";
  const sections = [
    { name: "Daily run", note: `Last: ${last ? `${when(last.at as string)}${last.action === "daily_run" ? "" : last.action === "daily_run_skipped" ? ", skipped" : ", failed"}` : "not yet"}. The timer fires at 5am Central (11:00 UTC).` },
    {
      name: "Email delivery",
      note: email.connected ? `Service connected. Sender address: ${email.sender ?? "not set"}.` : "No email service connected.",
    },
    { name: "Sending without review", note: `Automatic stages: ${autoStages}.` },
    { name: "Checks and limits" },
  ];

  const fixed = [
    ["Reminder schedule", `Courtesy ${-settings.stage_days.courtesy} days before due; then ${settings.stage_days.first}, ${settings.stage_days.second} and ${settings.stage_days.final} days past due`, "Collections policy"],
    ["Card write-off", `${settings.writeoff_days} days, warning ${settings.writeoff_warning_days} days before`, "Collections policy"],
    ["Books date", settings.as_of, "The data room is a snapshot"],
    ["Never automatic", "Second reminder, final notice, any top account, any edited wording", "COO's conditions"],
  ];

  return (
    <Shell run={run} current="settings">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      <p className="text-[13px] text-muted">
        Every change is recorded in the <Link href="/audit" className="text-accent hover:underline">audit trail</Link> and the invoices are sorted again. Which stages send automatically is set on the{" "}
        <Link href="/reminders" className="text-accent hover:underline">dunning schedule</Link>.
      </p>
      <div className="mt-4">
        <RunNowButton />
      </div>
      <div className="mt-4">
        <SettingsForm fields={fields} sections={sections} />
      </div>
      <section className="mt-5 rounded-lg border border-rule bg-surface text-[13px]">
        <h2 className="border-b border-rule px-4 py-2.5 text-[15px] font-semibold">Fixed for now</h2>
        <table className="w-full">
          <tbody>
            {fixed.map(([label, value, why]) => (
              <tr key={label} className="border-b border-rule/70 last:border-b-0">
                <td className="px-4 py-2 font-medium whitespace-nowrap">{label}</td>
                <td className="px-4 py-2">{value}</td>
                <td className="px-4 py-2 text-muted">{why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Shell>
  );
}
