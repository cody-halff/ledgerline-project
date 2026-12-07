import { db } from "@/lib/db";
import { readPendingTickets } from "@/lib/reader";
import { executeRun } from "@/lib/run";
import { loadFile } from "@/lib/upload";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Takes one CSV file as the request body, loads it, then reads any new tickets and sorts again. */
export async function POST(request: Request) {
  try {
    const text = await request.text();
    if (!text.trim()) throw new Error("The file is empty.");
    if (text.length > 4_000_000) throw new Error("The file is over 4 MB. Split it and upload the parts.");
    const result = await loadFile(text);
    let read = 0;
    if (result.kind === "tickets") {
      try {
        read = (await readPendingTickets()).read;
      } catch {
        // The reader runs again on the next refresh.
      }
    }
    await executeRun();
    return Response.json({ ok: true, ...result, tickets_read: read });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

/** Removes reminder history loaded from a file, so a corrected file can be loaded in its place. The history gate closes again. */
export async function DELETE() {
  try {
    const supa = db();
    const del = await supa.from("reminders").delete().eq("delivery", "before_tool").select("invoice_id");
    if (del.error) throw new Error(del.error.message);
    const up = await supa.from("settings").upsert({ key: "reminder_history_through", value: "", label: "Earlier reminders on record through", description: "Set when a reminder-history file is loaded." });
    if (up.error) throw new Error(up.error.message);
    await supa.from("events").insert({ actor: "AR Specialist", action: "reminder_history_cleared", detail: { removed: del.data?.length ?? 0 } });
    await executeRun();
    return Response.json({ ok: true, removed: del.data?.length ?? 0 });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
