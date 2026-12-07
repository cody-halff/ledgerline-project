import { readTickets, readerTag, type Correction } from "./ai/read-tickets";
import { db, fetchAll } from "./db";
import type { Invoice, Ticket, TicketRead } from "./types";

type Change = { ticket_id: string; before: string; after: string };

/** What a read amounts to for finance, in a few words. Used to tell whether a re-read changed anything. */
export function readVerdict(r: Pick<TicketRead, "is_dispute" | "invoice_ref" | "hold_flags" | "is_complaint"> | undefined): string {
  if (!r) return "nothing";
  const parts: string[] = [];
  if (r.is_dispute) parts.push(`dispute${r.invoice_ref ? ` of ${r.invoice_ref}` : ""}`);
  const flags = [...(r.hold_flags ?? [])].sort();
  if (flags.length) parts.push(flags.join(" + "));
  if (r.is_complaint && !r.is_dispute && flags.length === 0) parts.push("complaint");
  return parts.length ? parts.join(", ") : "nothing";
}

/** The reads finance has overruled, newest first, as worked examples for the reader. */
async function loadCorrections(): Promise<Correction[]> {
  const supa = db();
  const { data, error } = await supa
    .from("read_reviews")
    .select("ticket_id,note,read_snapshot")
    .eq("verdict", "rejected")
    .order("reviewed_at", { ascending: false })
    .limit(15);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  if (rows.length === 0) return [];
  const { data: tickets, error: tErr } = await supa
    .from("tickets")
    .select("ticket_id,subject,body")
    .in(
      "ticket_id",
      rows.map((r) => r.ticket_id),
    );
  if (tErr) throw new Error(tErr.message);
  const byId = new Map((tickets ?? []).map((t) => [t.ticket_id as string, t]));
  return rows.flatMap((r) => {
    const t = byId.get(r.ticket_id);
    if (!t) return [];
    return [
      {
        subject: String(t.subject ?? ""),
        body: String(t.body ?? "").replace(/\s+/g, " ").slice(0, 700),
        flagged_as: readVerdict(r.read_snapshot as TicketRead),
        note: (r.note as string | null) ?? null,
      },
    ];
  });
}

/**
 * The Collections Desk AI Reader. Reads every ticket that has not been read yet, or was read under an
 * older instruction, for customers with an open invoice. Runs as part of every refresh: nobody starts it.
 * Does up to `limit` tickets per call and says how many are left.
 */
export async function readPendingTickets(limit = 120) {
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
  if (custIds.length === 0) return { read: 0, remaining: 0, changed: [] as Change[] };

  const tickets = await fetchAll<Ticket>((from, to) =>
    supa
      .from("tickets")
      .select("ticket_id,created_at,customer_id,subject,body,category,priority,assignee,status")
      .in("customer_id", custIds)
      .order("ticket_id")
      .range(from, to),
  );
  const prior = await fetchAll<TicketRead>((from, to) =>
    supa.from("ticket_reads").select("*").eq("source", "ai").order("ticket_id").range(from, to),
  );
  const priorById = new Map(prior.map((r) => [r.ticket_id, r]));
  const tag = readerTag();
  const todo = tickets.filter((t) => priorById.get(t.ticket_id)?.model !== tag);
  if (todo.length === 0) return { read: 0, remaining: 0, changed: [] as Change[] };

  const batch = todo.slice(0, limit);
  const corrections = await loadCorrections();
  const { reads, usage, errors } = await readTickets(batch, openInvoices, { corrections });

  // Where a ticket had been read before, note whether the new read says something different.
  const changed: Change[] = [];
  let reread = 0;
  for (const r of reads) {
    const before = priorById.get(r.ticket_id);
    if (!before) continue;
    reread += 1;
    const was = readVerdict(before);
    const now = readVerdict(r);
    if (was !== now) changed.push({ ticket_id: r.ticket_id, before: was, after: now });
  }

  if (reads.length) {
    const { error } = await supa
      .from("ticket_reads")
      .upsert(
        reads.map((r) => ({ ...r, read_at: new Date().toISOString() })),
        { onConflict: "ticket_id" },
      );
    if (error) throw new Error(error.message);
  }
  await supa.from("events").insert({
    action: "tickets_read_by_ai",
    detail: {
      reader: tag,
      read: reads.length,
      first_read: reads.length - reread,
      reread,
      changed,
      corrections_shown: corrections.length,
      ...usage,
      errors: errors.slice(0, 3),
    },
  });
  if (reads.length === 0 && errors.length) throw new Error(errors[0]);

  return { read: reads.length, remaining: todo.length - reads.length, changed, usage };
}

/** Totals for the current instruction: how many tickets it has read and how many re-reads changed. */
export async function getReaderStats() {
  const tag = readerTag();
  const { data, error } = await db()
    .from("events")
    .select("at,detail")
    .eq("action", "tickets_read_by_ai")
    .order("id", { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  const mine = (data ?? []).filter((e) => (e.detail as { reader?: string }).reader === tag);
  const sum = (k: string) => mine.reduce((a, e) => a + Number((e.detail as Record<string, unknown>)[k] ?? 0), 0);
  const changed = mine.flatMap((e) => ((e.detail as { changed?: Change[] }).changed ?? []) as Change[]);
  return {
    tag,
    lastReadAt: (mine[0]?.at as string | undefined) ?? null,
    read: sum("read"),
    reread: sum("reread"),
    changed,
    inputTokens: sum("input_tokens"),
    outputTokens: sum("output_tokens"),
  };
}
