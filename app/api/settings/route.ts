import { db } from "@/lib/db";
import { getLatestRun } from "@/lib/read";
import { getReminderRows, stageReadiness } from "@/lib/reminders";
import { executeRun, getSettings } from "@/lib/run";
import { isPlaceholderLink, SETTING_META } from "@/lib/settings";
import type { Settings } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Stages that may ever send without a person. The second and final reminders are never on this list. */
const CAN_BE_AUTOMATIC = ["courtesy", "7-day"];

const whole = (min: number, max: number) => (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`Enter a number between ${min} and ${max}.`);
  return Math.round(n);
};
const oneOf = (options: string[]) => (v: unknown) => {
  if (!options.includes(String(v))) throw new Error(`Choose one of: ${options.join(", ")}.`);
  return String(v);
};

/** The settings a person can change in the app, each with its own check. Anything else is refused. */
const EDITABLE: Partial<Record<keyof Settings, (v: unknown) => unknown>> = {
  auto_send_stages: (v) => {
    if (!Array.isArray(v)) throw new Error("Say which stages send without review.");
    const stages = [...new Set(v.map(String))];
    const refused = stages.filter((s) => !CAN_BE_AUTOMATIC.includes(s));
    if (refused.length) throw new Error(`These stages are always reviewed by a person: ${refused.join(", ")}.`);
    return stages;
  },
  daily_run: oneOf(["every_day", "weekdays", "off"]),
  email_mode: (v) => {
    const mode = oneOf(["test", "live"])(v);
    if (mode === "live" && !process.env.EMAIL_FROM) {
      throw new Error("Live delivery needs a sender address on a verified domain first (EMAIL_FROM in the hosting settings).");
    }
    return mode;
  },
  payment_link_base: (v) => {
    const link = String(v ?? "").trim().slice(0, 200);
    if (!/^https:\/\/[^\s]+$/.test(link)) throw new Error("Enter the pay link as a full address starting with https://.");
    return link;
  },
  auto_send_wait_hours: whole(0, 72),
  min_days_between_reminders: whole(0, 60),
  auto_min_reviewed_sends: whole(0, 1000),
  auto_min_working_days: whole(0, 90),
  auto_max_edit_rate_pct: whole(0, 100),
  reply_minutes_assumed: whole(0, 600),
  person_only_alert_per_week: whole(1, 500),
  reminder_history_through: (v) => {
    const text = String(v ?? "").trim();
    if (!text) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) throw new Error("Enter the date as YYYY-MM-DD, or leave it empty.");
    return text;
  },
  review_threshold: whole(0, 1_000_000),
  credit_approval_limit: whole(0, 1_000_000),
  dispute_clock_days: whole(1, 30),
  top_account_count: whole(0, 500),
  escalate_after_days: whole(30, 365),
  hold_lookback_days: whole(7, 365),
  card_notice_after_days: whole(0, 60),
  weekly_note_to: (v) => {
    const to = String(v ?? "").trim().slice(0, 200);
    if (to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("Enter one email address, or leave it empty.");
    return to;
  },
  sender_name: (v) => {
    const name = String(v ?? "").trim().slice(0, 60);
    if (!name) throw new Error("Enter a name.");
    return name;
  },
};

/** Changes one or more settings, records who changed what, then sorts again so every invoice reflects it. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { auto_send_stages?: unknown; changes?: Record<string, unknown> };
    const changes: Record<string, unknown> = { ...(body.changes ?? {}) };
    if (body.auto_send_stages !== undefined) changes.auto_send_stages = body.auto_send_stages;
    const keys = Object.keys(changes) as (keyof Settings)[];
    if (keys.length === 0) throw new Error("Nothing to change.");
    const rows = keys.map((key) => {
      const check = EDITABLE[key];
      if (!check) throw new Error(`${key} cannot be changed here.`);
      return { key, value: check(changes[key]), label: SETTING_META[key].label, description: SETTING_META[key].description };
    });
    const supa = db();
    // A reminder with a dead pay link must never reach a customer.
    if (rows.some((r) => r.key === "email_mode" && r.value === "live")) {
      const link = String(rows.find((r) => r.key === "payment_link_base")?.value ?? (await getSettings()).payment_link_base);
      if (isPlaceholderLink(link)) throw new Error("Live delivery needs the real pay link first. The one in Settings is a placeholder, so every reminder would carry a dead link.");
    }
    // A stage can only be switched to automatic once it has earned it under full review.
    const turningOn = rows.find((r) => r.key === "auto_send_stages");
    if (turningOn) {
      const [settings, reminderRows, run] = await Promise.all([getSettings(), getReminderRows(), getLatestRun()]);
      const context = {
        spotMisses: run?.summary.review?.passMissed ?? 0,
        historyLoaded: Boolean(settings.reminder_history_through),
        feedFresh: Boolean(run && run.feed_date !== null && run.feed_date >= run.as_of),
      };
      for (const stage of (turningOn.value as string[]).filter((st) => !settings.auto_send_stages.includes(st))) {
        const r = stageReadiness(stage, reminderRows, settings, context);
        if (!r.ready) throw new Error(`Not yet: ${r.unmet.join("; ")}.`);
      }
    }
    const up = await supa.from("settings").upsert(rows);
    if (up.error) throw new Error(up.error.message);
    await supa.from("events").insert({
      actor: "AR Specialist",
      action: "settings_changed",
      detail: Object.fromEntries(rows.map((r) => [r.key, r.value])),
    });
    await executeRun();
    return Response.json({ ok: true, changed: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
