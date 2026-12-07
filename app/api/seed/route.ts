import { db, fetchAll, insertChunks } from "@/lib/db";
import {
  loadContacts,
  loadContracts,
  loadCustomers,
  loadInvoices,
  loadPayments,
  loadTickets,
} from "@/lib/data-files";
import { executeRun, writeDefaultSettings } from "@/lib/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Clears everything and reloads the data room exports, then runs the sort once.
 *
 * With { keep_reads: true } ("Start over"): the same clean slate, except that what the AI has already
 * read is put back afterwards: its reading of each ticket and each dispute brief. Every decision, send,
 * applied receipt, time entry, setting and audit-trail entry still goes. Nothing is re-read, so the
 * figures come back exactly as they were on the first morning.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { keep_reads?: boolean };
    const keep = body.keep_reads === true;
    const savedReads = keep ? await fetchAll<Record<string, unknown>>((from, to) => db().from("ticket_reads").select("*").eq("source", "ai").order("ticket_id").range(from, to)) : [];
    const savedBriefs = keep ? await fetchAll<Record<string, unknown>>((from, to) => db().from("disputes").select("invoice_id,ticket_ids,brief,brief_reader").order("invoice_id").range(from, to)) : [];
    const { error } = await db().rpc("reset_all");
    if (error) throw new Error(error.message);
    // A reload is a clean slate for the demo, so the team's reviews of the reader go too.
    const cleared = await db().from("read_reviews").delete().neq("ticket_id", "");
    if (cleared.error) throw new Error(cleared.error.message);
    const clearedDisputes = await db().from("disputes").delete().neq("invoice_id", "");
    if (clearedDisputes.error) throw new Error(clearedDisputes.error.message);
    for (const table of ["reminder_queue", "pass_checks"]) {
      const cleared2 = await db().from(table).delete().neq(table === "pass_checks" ? "ticket_id" : "invoice_id", "");
      if (cleared2.error) throw new Error(cleared2.error.message);
    }
    const clearedTime = await db().from("time_log").delete().gte("day", "1900-01-01");
    if (clearedTime.error) throw new Error(clearedTime.error.message);
    const clearedSent = await db().from("reminders").delete().neq("invoice_id", "");
    if (clearedSent.error) throw new Error(clearedSent.error.message);
    const [customers, contacts, contracts, invoices, payments, tickets] = await Promise.all([
      insertChunks("customers", loadCustomers()),
      insertChunks("contacts", loadContacts()),
      insertChunks("contracts", loadContracts()),
      insertChunks("invoices", loadInvoices()),
      insertChunks("payments", loadPayments()),
      insertChunks("tickets", loadTickets()),
    ]);
    if (savedReads.length) await insertChunks("ticket_reads", savedReads);
    if (savedBriefs.length) await insertChunks("disputes", savedBriefs.map((b) => ({ ...b, status: "to_decide" })));
    await writeDefaultSettings();
    const run = await executeRun();
    await db().from("events").insert({
      actor: "AR Specialist",
      action: keep ? "started_over" : "data_room_reloaded",
      detail: keep ? { kept: { ticket_reads: savedReads.length, dispute_briefs: savedBriefs.length } } : { loaded: { invoices, payments, tickets } },
    });
    return Response.json({ ok: true, kept: { reads: savedReads.length, briefs: savedBriefs.length }, loaded: { customers, contacts, contracts, invoices, payments, tickets }, run });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
