import { readPendingTickets } from "@/lib/reader";
import { executeRun } from "@/lib/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * One refresh: the AI Reader reads any ticket it has not read (or read under an older instruction),
 * then every open invoice is sorted again. If there were more tickets than one request can read,
 * `remaining` is above zero and the caller repeats.
 */
export async function POST() {
  try {
    let reading: { read: number; remaining: number; error?: string } = { read: 0, remaining: 0 };
    try {
      const r = await readPendingTickets();
      reading = { read: r.read, remaining: r.remaining };
    } catch (e) {
      // If the reader is unavailable, sort on the reads already stored and say so.
      reading = { read: 0, remaining: 0, error: e instanceof Error ? e.message : String(e) };
    }
    const run = await executeRun();
    return Response.json({ ok: true, run, reading });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
