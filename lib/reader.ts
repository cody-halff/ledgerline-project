import { readTickets, readerTag, type Correction } from "./ai/read-tickets";
import { db, fetchAll } from "./db";
import { readTicketByRule } from "./engine/tickets";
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
 * When two reads of one ticket differ, the tool acts on the more cautious combination: a hold or a
 * dispute either read found is kept, and a person is asked which read is right.
 */
export function cautious(a: TicketRead, b: TicketRead): TicketRead {
  return {
    ...a,
    is_dispute: a.is_dispute || b.is_dispute,
    withholding: a.withholding || b.withholding,
    invoice_ref: a.invoice_ref ?? b.invoice_ref,
    claim_type: a.claim_type ?? b.claim_type,
    claim_summary: a.claim_summary ?? b.claim_summary,
    is_complaint: a.is_complaint || b.is_complaint,
    hold_flags: [...new Set([...(a.hold_flags ?? []), ...(b.hold_flags ?? [])])],
    trigger_sentence: a.trigger_sentence ?? b.trigger_sentence,
  };
}

/** Puts two reads of the same ticket together: one stored read, marked with whether they agreed. */
export function combine(first: TicketRead, second: TicketRead): TicketRead {
  const was = readVerdict(first);
  const now = readVerdict(second);
  const agrees = was === now;
  return { ...(agrees ? first : cautious(first, second)), agrees, second: { first: was, second: now } };
}

/**
 * The Collections Desk AI Reader. Reads every ticket that has not been read yet, or was read under an
 * older instruction, for customers with an open invoice, plus any ticket the keyword rules flag for
 * any customer (so the two can be compared). Each ticket is read twice, separately; where the two reads
 * differ the cautious combination is stored and a person is asked. Runs as part of every refresh.
 * Does a limited number of tickets per call and says how many are left.
 */
export async function readPendingTickets(limit = 60) {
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
  const custIds = new Set(openInvoices.map((i) => i.customer_id));
  if (custIds.size === 0) return { read: 0, remaining: 0, changed: [] as Change[] };

  const everyTicket = await fetchAll<Ticket>((from, to) =>
    supa.from("tickets").select("ticket_id,created_at,customer_id,subject,body,category,priority,assignee,status").order("ticket_id").range(from, to),
  );
  const keywordFlag = (t: Ticket) => {
    const r = readTicketByRule(t);
    return r !== null && (r.is_dispute || r.hold_flags.length > 0);
  };
  const tickets = everyTicket.filter((t) => (t.customer_id !== null && custIds.has(t.customer_id)) || keywordFlag(t));
  const prior = await fetchAll<TicketRead>((from, to) =>
    supa.from("ticket_reads").select("*").eq("source", "ai").order("ticket_id").range(from, to),
  );
  const priorById = new Map(prior.map((r) => [r.ticket_id, r]));
  const tag = readerTag();
  // Never read, or read under an older instruction: both reads are needed.
  const fresh = tickets.filter((t) => priorById.get(t.ticket_id)?.model !== tag);
  // Read once under this instruction, before the second read existed: only the second is needed.
  const single = tickets.filter((t) => {
    const p = priorById.get(t.ticket_id);
    return p?.model === tag && (p.agrees === null || p.agrees === undefined);
  });
  if (fresh.length === 0 && single.length === 0) return { read: 0, remaining: 0, changed: [] as Change[] };

  const corrections = await loadCorrections();
  const usage = { input_tokens: 0, output_tokens: 0, calls: 0 };
  const errors: string[] = [];
  const add = (u: { input_tokens: number; output_tokens: number; calls: number }, e: string[]) => {
    usage.input_tokens += u.input_tokens;
    usage.output_tokens += u.output_tokens;
    usage.calls += u.calls;
    errors.push(...e);
  };

  const stored: TicketRead[] = [];
  let firstReads = 0;
  if (fresh.length) {
    const batch = fresh.slice(0, limit);
    const one = await readTickets(batch, openInvoices, { corrections });
    add(one.usage, one.errors);
    const two = await readTickets(batch, openInvoices, { corrections });
    add(two.usage, two.errors);
    const secondById = new Map(two.reads.map((r) => [r.ticket_id, r]));
    for (const r of one.reads) {
      const again = secondById.get(r.ticket_id);
      // If the second read failed, keep the first and leave the second for the next refresh.
      stored.push(again ? combine(r, again) : r);
    }
    firstReads = one.reads.length;
  } else {
    const batch = single.slice(0, limit * 2);
    const two = await readTickets(batch, openInvoices, { corrections });
    add(two.usage, two.errors);
    for (const r of two.reads) stored.push(combine(priorById.get(r.ticket_id)!, r));
  }

  // Where a ticket had been read under an older instruction, note whether the new read says something different.
  const changed: Change[] = [];
  let reread = 0;
  if (fresh.length) {
    for (const r of stored) {
      const before = priorById.get(r.ticket_id);
      if (!before) continue;
      reread += 1;
      const was = readVerdict(before);
      const now = readVerdict(r);
      if (was !== now) changed.push({ ticket_id: r.ticket_id, before: was, after: now });
    }
  }
  const disagreed = stored
    .filter((r) => r.agrees === false)
    .map((r) => ({ ticket_id: r.ticket_id, first: r.second?.first ?? "", second: r.second?.second ?? "" }));

  if (stored.length) {
    const { error } = await supa
      .from("ticket_reads")
      .upsert(
        stored.map((r) => ({ ...r, agrees: r.agrees ?? null, second: r.second ?? null, read_at: new Date().toISOString() })),
        { onConflict: "ticket_id" },
      );
    if (error) throw new Error(error.message);
  }
  await supa.from("events").insert({
    action: "tickets_read_by_ai",
    detail: {
      reader: tag,
      read: firstReads,
      first_read: firstReads - reread,
      reread,
      second_reads: stored.filter((r) => r.agrees !== null && r.agrees !== undefined).length,
      disagreed,
      changed,
      corrections_shown: corrections.length,
      ...usage,
      errors: errors.slice(0, 3),
    },
  });
  if (stored.length === 0 && errors.length) throw new Error(errors[0]);

  const done = new Set(stored.filter((r) => r.agrees !== null && r.agrees !== undefined).map((r) => r.ticket_id));
  const remaining = [...fresh, ...single].filter((t) => !done.has(t.ticket_id)).length;
  return { read: stored.length, remaining, changed, disagreed, usage };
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
  const disagreed = mine.flatMap((e) => ((e.detail as { disagreed?: { ticket_id: string; first: string; second: string }[] }).disagreed ?? []));
  return {
    tag,
    lastReadAt: (mine[0]?.at as string | undefined) ?? null,
    read: sum("read"),
    reread: sum("reread"),
    changed,
    disagreed,
    secondReads: sum("second_reads"),
    inputTokens: sum("input_tokens"),
    outputTokens: sum("output_tokens"),
  };
}
