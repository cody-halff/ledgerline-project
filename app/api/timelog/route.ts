import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** The AR Specialist's own note of time spent on customer replies and on chasing colleagues for answers, one row per day. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { day?: string; replies?: number; chasing?: number; note?: string };
    const day = String(body.day ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Choose the day.");
    const minutes = (v: unknown) => {
      const n = Math.round(Number(v ?? 0));
      if (!Number.isFinite(n) || n < 0 || n > 600) throw new Error("Enter minutes between 0 and 600.");
      return n;
    };
    const row = { day, replies_minutes: minutes(body.replies), chasing_minutes: minutes(body.chasing), note: body.note ? String(body.note).slice(0, 200) : null, logged_at: new Date().toISOString() };
    const supa = db();
    if (row.replies_minutes === 0 && row.chasing_minutes === 0) {
      // Zero for both clears the day, so a mistaken entry does not count as a logged day.
      const del = await supa.from("time_log").delete().eq("day", day);
      if (del.error) throw new Error(del.error.message);
    } else {
      const up = await supa.from("time_log").upsert(row, { onConflict: "day" });
      if (up.error) throw new Error(up.error.message);
    }
    await supa.from("events").insert({ actor: "AR Specialist", action: "time_logged", detail: { day, replies_minutes: row.replies_minutes, chasing_minutes: row.chasing_minutes } });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
