import { db, fetchAll, insertChunks } from "./db";
import { DEFAULT_SETTINGS, SETTING_META } from "./settings";
import { runEngine } from "./engine/sort";
import { summarise } from "./engine/summary";
import { readTicketByRule } from "./engine/tickets";
import { readerTag } from "./ai/read-tickets";
import { dueDrafts, getReminderRows, reminderCounts } from "./reminders";
import type { Contact, Customer, Invoice, Payment, Settings, Ticket, TicketRead } from "./types";

export async function getSettings(): Promise<Settings> {
  const { data, error } = await db().from("settings").select("key,value");
  if (error) throw new Error(error.message);
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of data ?? []) s[row.key] = row.value;
  return s as Settings;
}

export async function writeDefaultSettings() {
  const rows = (Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]).map((key) => ({
    key,
    value: DEFAULT_SETTINGS[key],
    label: SETTING_META[key].label,
    description: SETTING_META[key].description,
  }));
  const { error } = await db().from("settings").upsert(rows);
  if (error) throw new Error(error.message);
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** One run: read the ledger, the receipts and the tickets, sort every open invoice, record why. */
export async function executeRun() {
  const supa = db();
  const settings = await getSettings();
  const { data: runRow, error: runErr } = await supa
    .from("runs")
    .insert({ as_of: settings.as_of })
    .select("id")
    .single();
  if (runErr) throw new Error(runErr.message);
  const runId = runRow.id as number;

  const openRaw = await fetchAll<Record<string, unknown>>((from, to) =>
    supa
      .from("invoices")
      .select("invoice_id,customer_id,customer_name,type,issue_date,due_date,amount,status,paid_date,payment_method")
      .in("status", ["open", "overdue", "payment_failed"])
      .order("invoice_id")
      .range(from, to),
  );
  const openInvoices = openRaw.map((r) => ({ ...r, amount: Number(r.amount) })) as Invoice[];

  const custRaw = await fetchAll<Record<string, unknown>>((from, to) =>
    supa
      .from("customers")
      .select(
        "customer_id,name,plan,status,payment_method,billing_frequency,current_seats,current_arr,renewal_date,account_manager",
      )
      .order("customer_id")
      .range(from, to),
  );
  const customers = custRaw.map((r) => ({ ...r, current_arr: num(r.current_arr) })) as Customer[];

  const custIds = [...new Set(openInvoices.map((i) => i.customer_id))];
  const contacts = custIds.length
    ? await fetchAll<Contact>((from, to) =>
        supa.from("contacts").select("*").in("customer_id", custIds).order("contact_id").range(from, to),
      )
    : [];

  const payRaw = await fetchAll<Record<string, unknown>>((from, to) =>
    supa.from("payments").select("*").is("invoice_id", null).order("payment_id").range(from, to),
  );
  const unappliedPayments = payRaw.map((r) => ({ ...r, amount: Number(r.amount) })) as Payment[];

  const { data: lastPay } = await supa
    .from("payments")
    .select("received_date")
    .order("received_date", { ascending: false })
    .limit(1);
  const feedDate = (lastPay?.[0]?.received_date as string | undefined) ?? null;

  const tickets = custIds.length
    ? await fetchAll<Ticket>((from, to) =>
        supa
          .from("tickets")
          .select("ticket_id,created_at,customer_id,subject,body,category,priority,assignee,status")
          .in("customer_id", custIds)
          .order("ticket_id")
          .range(from, to),
      )
    : [];

  // Stored AI reads win over rule reads for the same ticket.
  const stored = tickets.length
    ? await fetchAll<TicketRead>((from, to) =>
        supa.from("ticket_reads").select("*").eq("source", "ai").order("ticket_id").range(from, to),
      )
    : [];
  // A person's review of a read outranks the read. "Rejected" means: not a reason to hold an invoice.
  const { data: reviewRows, error: revErr } = await supa.from("read_reviews").select("ticket_id,verdict");
  if (revErr) throw new Error(revErr.message);
  const verdictByTicket = new Map((reviewRows ?? []).map((r) => [r.ticket_id as string, r.verdict as "confirmed" | "rejected"]));
  const aiById = new Map(
    stored.map((r) => {
      const overruled = verdictByTicket.get(r.ticket_id) === "rejected";
      return [
        r.ticket_id,
        overruled
          ? { ...r, is_dispute: false, withholding: false, is_complaint: false, hold_flags: [] as string[] }
          : { ...r, hold_flags: r.hold_flags ?? [] },
      ];
    }),
  );
  const staleReads = stored.filter((r) => r.model !== readerTag()).length;
  const ruleReads = tickets
    .filter((t) => !aiById.has(t.ticket_id))
    .map(readTicketByRule)
    .filter((r): r is TicketRead => r !== null);
  const ticketIds = new Set(tickets.map((t) => t.ticket_id));
  const ticketReads = [...ruleReads, ...[...aiById.values()].filter((r) => ticketIds.has(r.ticket_id))];

  // Where the AI read and the keyword rules disagree, keep the ticket ids so people can inspect them.
  const comparison = { both: [] as string[], aiOnly: [] as string[], ruleOnly: [] as string[] };
  for (const t of tickets) {
    const ai = aiById.get(t.ticket_id);
    if (!ai) continue;
    const rule = readTicketByRule(t);
    const aiFlag = ai.is_dispute || ai.hold_flags.length > 0;
    const ruleFlag = rule !== null && (rule.is_dispute || rule.hold_flags.length > 0);
    if (aiFlag && ruleFlag) comparison.both.push(t.ticket_id);
    else if (aiFlag) comparison.aiOnly.push(t.ticket_id);
    else if (ruleFlag) comparison.ruleOnly.push(t.ticket_id);
  }

  const out = runEngine({ settings, openInvoices, customers, contacts, unappliedPayments, tickets, ticketReads });
  const summary = summarise(out.states);

  // Which holds a person should check: every ticket read holding invoices worth the review value or more.
  const heldByTicket = new Map<string, number>();
  const ticketHolds = out.states.filter((s) => (s.grp === "disputed" || s.grp === "on_hold") && Array.isArray(s.detail.ticket_ids));
  for (const s of ticketHolds) {
    for (const tid of s.detail.ticket_ids as string[]) {
      heldByTicket.set(tid, (heldByTicket.get(tid) ?? 0) + Number(s.detail.amount ?? 0));
    }
  }
  const needsReview = (tid: string) =>
    (heldByTicket.get(tid) ?? 0) >= settings.review_threshold && !verdictByTicket.has(tid);
  const review = { threshold: settings.review_threshold, toReview: 0, toReviewAmount: 0, confirmed: 0, rejected: 0 };
  for (const [tid, amount] of heldByTicket) {
    if (needsReview(tid)) {
      review.toReview += 1;
      review.toReviewAmount += amount;
    }
  }
  for (const v of verdictByTicket.values()) review[v] += 1;
  for (const s of ticketHolds) {
    const ids = s.detail.ticket_ids as string[];
    s.detail.review = ids.some(needsReview)
      ? "To review"
      : ids.some((t) => verdictByTicket.get(t) === "confirmed")
        ? "Confirmed by a person"
        : "Below review value";
  }

  // Write results.
  const del1 = await supa.from("invoice_state").delete().neq("invoice_id", "");
  if (del1.error) throw new Error(del1.error.message);
  await insertChunks(
    "invoice_state",
    out.states.map((s) => ({ ...s, run_id: runId })),
  );

  const del2 = await supa.from("payment_matches").delete().eq("status", "proposed");
  if (del2.error) throw new Error(del2.error.message);
  if (out.matches.length) {
    const { error } = await supa.from("payment_matches").upsert(
      out.matches.map((m) => ({
        payment_id: m.payment_id,
        run_id: runId,
        how: m.how,
        confidence: m.confidence,
        candidates: m.candidates,
        proposed_invoice_id: m.proposed_invoice_id,
      })),
      { onConflict: "payment_id", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  }

  if (ruleReads.length) {
    const del3 = await supa.from("ticket_reads").delete().eq("source", "rule");
    if (del3.error) throw new Error(del3.error.message);
    await insertChunks("ticket_reads", ruleReads);
  }

  const fullSummary = {
    ...summary,
    unappliedPayments: unappliedPayments.length,
    unappliedAmount: unappliedPayments.reduce((a, p) => a + p.amount, 0),
    topAccounts: out.topAccountIds.length,
    topAccountThreshold: out.topAccountThreshold,
    ticketsRead: tickets.length,
    ruleReads: ruleReads.length,
    aiReads: tickets.filter((t) => aiById.has(t.ticket_id)).length,
    readComparison: comparison,
    reader: { tag: readerTag(), stale: staleReads },
    reminders: reminderCounts(dueDrafts(out.states, settings), await getReminderRows()),
    review,
    topAccountSentUnread: 0,
  };
  await supa.from("events").insert({
    run_id: runId,
    action: "run_completed",
    detail: {
      open: summary.open,
      overdue: summary.overdue,
      held: summary.groups.cash_to_apply.count + summary.groups.disputed.count + summary.groups.on_hold.count,
      for_a_person: summary.personRead,
      can_send_unreviewed: summary.autoSend,
    },
  });
  const upd = await supa
    .from("runs")
    .update({ finished_at: new Date().toISOString(), feed_date: feedDate, summary: fullSummary })
    .eq("id", runId);
  if (upd.error) throw new Error(upd.error.message);

  return { runId, feedDate, summary: fullSummary };
}
