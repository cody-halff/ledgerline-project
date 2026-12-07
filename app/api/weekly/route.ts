import { sendWeeklyNote } from "@/lib/weekly";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A person sends the weekly note now. The Monday timer sends it through the daily run instead. */
export async function POST() {
  try {
    const r = await sendWeeklyNote({ actor: "AR Specialist", onlyIfDue: false });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
