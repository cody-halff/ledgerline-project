import { readTickets, READ_MODEL } from "@/lib/ai/read-tickets";
import { db, fetchAll } from "@/lib/db";
import type { Invoice, Ticket } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PER_CALL = 120;

/**
 * Reads, with AI, the tickets of every customer that has an open invoice.
 * Does up to 120 tickets per request and says how many are left, so the caller can repeat.
 */
export async function POST() {
  try {
    const supa = db();
    const openRaw = await fetchAll<Record<string, unknown>>((from, to) =>
      supa
        .from("invoices")
        .select("invoice_id,customer_id,customer_name,type,issue_date,due_date,amount,status,paid_date,payment_method")
        .in("status", ["open", "overdue", "payment_failed"])
        .order("invoice_id")
        .range(from, to),
    );
    const openInvoices = openRaw.map((r) => ({ ...r, amount: Number(r.amount) })) as Invoice[];
    const custIds = [...new Set(openInvoices.map((i) => i.customer_id))];
    if (custIds.length === 0) return Response.json({ ok: true, read: 0, remaining: 0 });

    const tickets = await fetchAll<Ticket>((from, to) =>
      supa
        .from("tickets")
        .select("ticket_id,created_at,customer_id,subject,body,category,priority,assignee,status")
        .in("customer_id", custIds)
        .order("ticket_id")
        .range(from, to),
    );
    const done = await fetchAll<{ ticket_id: string }>((from, to) =>
      supa.from("ticket_reads").select("ticket_id").eq("source", "ai").order("ticket_id").range(from, to),
    );
    const doneIds = new Set(done.map((d) => d.ticket_id));
    const todo = tickets.filter((t) => !doneIds.has(t.ticket_id));
    const batch = todo.slice(0, PER_CALL);

    const { reads, usage, errors } = await readTickets(batch, openInvoices);
    if (reads.length) {
      const { error } = await supa.from("ticket_reads").upsert(reads, { onConflict: "ticket_id" });
      if (error) throw new Error(error.message);
    }
    await supa.from("events").insert({
      action: "tickets_read_by_ai",
      detail: { model: READ_MODEL, read: reads.length, ...usage, errors: errors.slice(0, 3) },
    });
    if (reads.length === 0 && errors.length) throw new Error(errors[0]);

    return Response.json({
      ok: true,
      model: READ_MODEL,
      read: reads.length,
      remaining: todo.length - reads.length,
      usage,
      errors: errors.slice(0, 3),
    });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
