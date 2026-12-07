import { db } from "@/lib/db";
import { executeRun } from "@/lib/run";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * A person's check of one AI read. "confirmed" leaves the hold in place; "rejected" means the ticket is
 * not a reason to hold an invoice, so the hold is released and the ticket becomes an example for the
 * reader; "undo" removes the check. The invoices are sorted again straight away.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { ticket_id?: string; verdict?: string; note?: string; kind?: string };
    const ticketId = String(body.ticket_id ?? "");
    const verdict = String(body.verdict ?? "");
    if (!/^T\d+$/.test(ticketId)) throw new Error("Which ticket is this for?");

    // A spot check on a ticket the reader passed: agree there is nothing to hold, or say it missed something.
    if (body.kind === "pass") {
      if (!["agree", "missed", "undo"].includes(verdict)) throw new Error("Choose agree, missed, or undo.");
      const reason = body.note ? String(body.note).trim().slice(0, 500) : null;
      if (verdict === "missed" && !reason) throw new Error("Say what the reader missed. The reason is kept on the record.");
      const supa = db();
      if (verdict === "undo") {
        const del = await supa.from("pass_checks").delete().eq("ticket_id", ticketId);
        if (del.error) throw new Error(del.error.message);
      } else {
        const up = await supa.from("pass_checks").upsert({ ticket_id: ticketId, verdict, note: reason, checked_at: new Date().toISOString() }, { onConflict: "ticket_id" });
        if (up.error) throw new Error(up.error.message);
      }
      await supa.from("events").insert({
        actor: "AR Specialist",
        action: verdict === "undo" ? "pass_undone" : verdict === "agree" ? "pass_agreed" : "pass_missed",
        detail: { ticket_id: ticketId, note: reason },
      });
      const run = await executeRun();
      return Response.json({ ok: true, review: run.summary.review });
    }

    if (!["confirmed", "rejected", "undo"].includes(verdict)) throw new Error("Choose confirm, not a reason to hold, or undo.");
    const note = body.note ? String(body.note).trim().slice(0, 500) : null;
    if (verdict === "rejected" && !note) throw new Error("Say why this is not a reason to hold. The reason is kept on the record and shown to the reader.");
    const supa = db();

    if (verdict === "undo") {
      const del = await supa.from("read_reviews").delete().eq("ticket_id", ticketId);
      if (del.error) throw new Error(del.error.message);
    } else {
      const { data: read, error: readErr } = await supa.from("ticket_reads").select("*").eq("ticket_id", ticketId).maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!read) throw new Error(`No read is stored for ${ticketId}.`);
      const up = await supa.from("read_reviews").upsert(
        { ticket_id: ticketId, verdict, note, read_snapshot: read, reviewed_at: new Date().toISOString() },
        { onConflict: "ticket_id" },
      );
      if (up.error) throw new Error(up.error.message);
    }
    await supa.from("events").insert({
      actor: "AR Specialist",
      action: verdict === "undo" ? "read_check_undone" : verdict === "confirmed" ? "read_confirmed" : "read_overruled",
      detail: { ticket_id: ticketId, note },
    });
    const run = await executeRun();
    return Response.json({ ok: true, review: run.summary.review });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
