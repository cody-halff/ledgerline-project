import { executeRun } from "@/lib/run";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST() {
  try {
    const run = await executeRun();
    return Response.json({ ok: true, run });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
