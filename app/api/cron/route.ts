import { sendAutomaticBatch } from "@/lib/batch";
import { db } from "@/lib/db";
import { prepareBriefs } from "@/lib/disputes";
import { getStates } from "@/lib/read";
import { readPendingTickets } from "@/lib/reader";
import { executeRun, getSettings } from "@/lib/run";
import { sendWeeklyNote } from "@/lib/weekly";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The daily run. Vercel's timer calls this once a day (see vercel.json); the Daily run setting decides
 * whether it does the work that day. In order: read new tickets, sort every open invoice, write dispute
 * briefs, send the automatic reminders that have waited their day, and on Mondays send the weekly note.
 */
async function dailyRun(actor: "timer" | "AR Specialist") {
  const supa = db();
  const result: Record<string, unknown> = {};
  try {
    let read = 0;
    for (let i = 0; i < 4; i += 1) {
      const r = await readPendingTickets();
      read += r.read;
      if (r.remaining <= 0 || r.read === 0) break;
    }
    result.tickets_read = read;
  } catch (e) {
    result.reader_error = e instanceof Error ? e.message : String(e);
  }
  try {
    const run = await executeRun();
    result.run_id = run.runId;
    result.overdue = run.summary.overdueAmount;
    try {
      result.briefs_written = (await prepareBriefs(await getStates())).written;
    } catch (e) {
      result.briefs_error = e instanceof Error ? e.message : String(e);
    }
    try {
      const b = await sendAutomaticBatch({ respectWait: true, actor: "timer" });
      result.reminders_sent = b.sent;
      result.reminders_waiting = b.waiting;
    } catch (e) {
      result.batch_held = e instanceof Error ? e.message : String(e);
    }
    // Mondays (Central time): the weekly note for the COO, once.
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "long" }).format(new Date());
    if (weekday === "Monday") {
      try {
        const w = await sendWeeklyNote({ actor, onlyIfDue: true });
        result.weekly_note = w.sent ? "sent" : w.reason;
      } catch (e) {
        result.weekly_note_error = e instanceof Error ? e.message : String(e);
      }
    }
    await supa.from("events").insert({ actor, action: "daily_run", run_id: run.runId, detail: result });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await supa.from("events").insert({ actor, action: "daily_run_failed", detail: { ...result, error } });
    return Response.json({ ok: false, error }, { status: 500 });
  }
}

/** Called by the timer. Skips the work on days the Daily run setting excludes. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const fromTimer = (request.headers.get("user-agent") ?? "").includes("vercel-cron");
  if (secret ? request.headers.get("authorization") !== `Bearer ${secret}` : !fromTimer) {
    return new Response("Unauthorized", { status: 401 });
  }
  const settings = await getSettings();
  const day = new Date().getUTCDay();
  if (settings.daily_run === "off" || (settings.daily_run === "weekdays" && (day === 0 || day === 6))) {
    await db().from("events").insert({ actor: "timer", action: "daily_run_skipped", detail: { setting: settings.daily_run } });
    return Response.json({ ok: true, skipped: settings.daily_run });
  }
  return dailyRun("timer");
}

/** The same run, started by a person from the Settings page. It does not wait for the timer or check the day. */
export async function POST() {
  return dailyRun("AR Specialist");
}
