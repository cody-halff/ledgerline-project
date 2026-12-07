import { db, fetchAll, insertChunks } from "./db";
import { DEFAULT_SETTINGS, SETTING_META } from "./settings";
import { runEngine } from "./engine/sort";
import { summarise } from "./engine/summary";
import { ledgerFigures, type LedgerRow } from "./engine/ledger";
import { readTicketByRule } from "./engine/tickets";
import { readerTag } from "./ai/read-tickets";
import { dueDrafts, getReminderRows, reminderCounts } from "./reminders";
import { disputeCounts, getDisputeRows } from "./disputes";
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

export type HistoryPoint = { month: string; overdue: number; invoices: number };

/**
 * Overdue balance at each of the last 13 month ends, rebuilt from the invoice ledger: an invoice counts
 * if it was past due and unpaid on that day. Written-off card invoices count until the write-off age.
 */
async function overdueHistory(asOf: string, writeoffDays: number): Promise<HistoryPoint[]> {
  const supa = db();
  const all = await fetchAll<Record<string, unknown>>((from, to) =>
    supa.from("invoices").select("invoice_id,issue_date,due_date,amount,status,paid_date").order("invoice_id").range(from, to),
  );
  const ends: string[] = [];
  const d = new Date(`${asOf}T00:00:00Z`);
  for (let i = 0; i < 13; i += 1) {
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i + 1, 0));
    ends.unshift(end.toISOString().slice(0, 10));
  }
  return ends.map((end) => {
    let overdue = 0;
    let invoices = 0;
    for (const r of all) {
      const due = String(r.due_date);
      if (!(due < end && String(r.issue_date) <= end)) continue;
      const open =
        r.status === "written_off"
          ? (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000 <= writeoffDays
          : r.paid_date === null || String(r.paid_date) > end;
      if (open) {
        overdue += Number(r.amount);
        invoices += 1;
      }
    }
    return { month: end, overdue: Math.round(overdue), invoices };
  });
}

/** The yearly figures (see lib/engine/ledger.ts), read from the whole invoice ledger. */
async function ledgerStats(asOf: string, settings: Settings, topIds: Set<string>) {
  const supa = db();
  const all = await fetchAll<LedgerRow>((from, to) =>
    supa.from("invoices").select("invoice_id,customer_id,due_date,amount,status,paid_date,payment_method").order("invoice_id").range(from, to),
  );
  const { count: receipts, error } = await supa
    .from("payments")
    .select("payment_id", { count: "exact", head: true })
    .neq("method", "card")
    .gt("received_date", new Date(Date.parse(`${asOf}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10))
    .lte("received_date", asOf);
  if (error) throw new Error(error.message);
  return ledgerFigures(all, receipts ?? 0, asOf, settings, topIds);
}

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
  // A receipt a person has said is not for these invoices no longer holds anything.
  const { data: decided, error: roErr } = await supa.from("payment_matches").select("payment_id,status,placed_customer_id").in("status", ["rejected", "placed"]);
  if (roErr) throw new Error(roErr.message);
  const ruledOutIds = new Set((decided ?? []).filter((r) => r.status === "rejected").map((r) => r.payment_id as string));
  // A receipt a person has placed with a customer is matched as if the bank line carried that customer's name.
  const nameById = new Map(customers.map((c) => [c.customer_id, c.name]));
  const placedName = new Map(
    (decided ?? []).filter((r) => r.status === "placed" && nameById.has(String(r.placed_customer_id))).map((r) => [r.payment_id as string, nameById.get(String(r.placed_customer_id)) as string]),
  );
  const unappliedPayments = (payRaw.map((r) => ({ ...r, amount: Number(r.amount) })) as Payment[])
    .filter((p) => !ruledOutIds.has(p.payment_id))
    .map((p) => (placedName.has(p.payment_id) ? { ...p, payer_name: placedName.get(p.payment_id) ?? p.payer_name } : p));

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
  // Disputes a person has closed. "Stands": the account manager decided the invoice is right, so its
  // tickets stop holding it. "Corrected": a corrected invoice was issued, handled after the sort.
  const disputeRows = await getDisputeRows();
  const settledTickets = new Set(disputeRows.filter((d) => d.status === "stands").flatMap((d) => d.ticket_ids));
  // Spot checks: where a person says the reader passed a ticket it should have held on, the hold is added.
  const { data: passRows, error: passErr } = await supa.from("pass_checks").select("ticket_id,verdict,note");
  if (passErr) throw new Error(passErr.message);
  const missedNote = new Map((passRows ?? []).filter((p) => p.verdict === "missed").map((p) => [p.ticket_id as string, (p.note as string | null) ?? ""]));
  const aiById = new Map(
    stored.map((r) => {
      const overruled = verdictByTicket.get(r.ticket_id) === "rejected" || settledTickets.has(r.ticket_id);
      if (missedNote.has(r.ticket_id)) {
        return [
          r.ticket_id,
          { ...r, hold_flags: [...new Set([...(r.hold_flags ?? []), "hold added by a person"])], trigger_sentence: r.trigger_sentence ?? missedNote.get(r.ticket_id) ?? null },
        ];
      }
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
  // The reader also reads tickets the keyword rules flag for customers with nothing open, so the
  // comparison covers the tickets most likely to fool a keyword.
  const outsideIds = stored.filter((r) => !ticketIds.has(r.ticket_id)).map((r) => r.ticket_id);
  const outside: Ticket[] = [];
  for (let i = 0; i < outsideIds.length; i += 150) {
    const { data, error } = await supa
      .from("tickets")
      .select("ticket_id,created_at,customer_id,subject,body,category,priority,assignee,status")
      .in("ticket_id", outsideIds.slice(i, i + 150));
    if (error) throw new Error(error.message);
    outside.push(...((data ?? []) as Ticket[]));
  }
  const comparison = { both: [] as string[], aiOnly: [] as string[], ruleOnly: [] as string[] };
  for (const t of [...tickets, ...outside]) {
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
  // A corrected invoice replaces the disputed one: smaller amount, fresh 30-day terms, no longer overdue.
  for (const d of disputeRows.filter((x) => x.status === "corrected" && x.corrected_amount !== null)) {
    const s = out.states.find((x) => x.invoice_id === d.invoice_id);
    if (!s) continue;
    const original = Number(s.detail.amount ?? 0);
    const sinceClosed = d.closed_at ? Math.floor((Date.now() - Date.parse(d.closed_at)) / 86_400_000) : 0;
    s.grp = "not_due";
    s.rule_id = "not_due";
    s.stage = null;
    s.is_overdue = false;
    s.days_past_due = sinceClosed - 30;
    s.owner = "Tool";
    s.route = "No action yet. The reminder schedule starts again from the new due date.";
    s.reason = `Corrected invoice issued ${(d.closed_at ?? "").slice(0, 10)}: $${original.toLocaleString("en-US")} less a credit of $${Number(d.credit ?? 0).toLocaleString("en-US")}. New 30-day terms.`;
    s.detail = { ...s.detail, amount: d.corrected_amount, original_amount: original, credit: d.credit, corrected: true };
  }
  const summary = summarise(out.states);

  // Which holds a person should check: every ticket read holding invoices worth the review value or more.
  const heldByTicket = new Map<string, number>();
  const ticketHolds = out.states.filter((s) => (s.grp === "disputed" || s.grp === "on_hold") && Array.isArray(s.detail.ticket_ids));
  for (const s of ticketHolds) {
    for (const tid of s.detail.ticket_ids as string[]) {
      heldByTicket.set(tid, (heldByTicket.get(tid) ?? 0) + Number(s.detail.amount ?? 0));
    }
  }
  // A hold a person added in the spot check is already a person's decision, so it is not queued for review.
  // A ticket the reader read two ways is checked whatever the amount.
  const disagreedIds = new Set(stored.filter((r) => r.agrees === false).map((r) => r.ticket_id));
  const needsReview = (tid: string) =>
    ((heldByTicket.get(tid) ?? 0) >= settings.review_threshold || disagreedIds.has(tid)) && !verdictByTicket.has(tid) && !missedNote.has(tid);
  const review = {
    threshold: settings.review_threshold,
    toReview: 0,
    toReviewAmount: 0,
    confirmed: 0,
    rejected: 0,
    passAgreed: (passRows ?? []).filter((p) => p.verdict === "agree").length,
    passMissed: missedNote.size,
    readTwice: stored.filter((r) => r.agrees !== null && r.agrees !== undefined).length,
    disagreed: disagreedIds.size,
    disagreedHolding: [...disagreedIds].filter((tid) => heldByTicket.has(tid)).length,
  };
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
      : ids.some((t) => missedNote.has(t))
        ? "Hold added by a person"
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

  // Note when each due reminder first appeared, so an automatic one can wait a day before it sends.
  const dueNow = dueDrafts(out.states, settings);
  if (dueNow.length) {
    const q = await supa
      .from("reminder_queue")
      .upsert(
        dueNow.map((d) => ({ invoice_id: d.draft.invoice_id, stage: d.draft.stage })),
        { onConflict: "invoice_id,stage", ignoreDuplicates: true },
      );
    if (q.error) throw new Error(q.error.message);
  }

  const { data: queueRows, error: queueErr } = await supa.from("reminder_queue").select("invoice_id,stage,first_seen_at");
  if (queueErr) throw new Error(queueErr.message);
  const weekAgo = Date.now() - 7 * 86_400_000;
  const topInvoices = new Set(out.states.filter((s) => s.top_account).map((s) => s.invoice_id));
  const personOnlyThisWeek = (queueRows ?? []).filter(
    (q) => Date.parse(q.first_seen_at as string) >= weekAgo && (q.stage === "21-day" || q.stage === "45-day" || topInvoices.has(q.invoice_id as string)),
  ).length;

  if (ruleReads.length) {
    const del3 = await supa.from("ticket_reads").delete().eq("source", "rule");
    if (del3.error) throw new Error(del3.error.message);
    await insertChunks("ticket_reads", ruleReads);
  }

  // History only changes when the books date does, so carry it forward from the last run when possible.
  const { data: prevRun } = await supa.from("runs").select("as_of,summary").not("finished_at", "is", null).order("id", { ascending: false }).limit(1);
  const prevSummary = prevRun?.[0]?.summary as { history?: HistoryPoint[]; writeoffs?: unknown; volumes?: unknown; statsFor?: string } | undefined;
  const prevHistory = prevSummary?.history;
  const history =
    prevRun?.[0]?.as_of === settings.as_of && prevHistory?.length ? prevHistory : await overdueHistory(settings.as_of, settings.writeoff_days);
  // The yearly figures depend on the books date and on the settings that define a stage, so they are redone when either changes.
  const statsFor = JSON.stringify([settings.as_of, settings.stage_days, settings.writeoff_days, settings.card_notice_after_days, settings.top_account_count]);
  const stats =
    prevSummary?.statsFor === statsFor && prevSummary.writeoffs && prevSummary.volumes
      ? { writeoffs: prevSummary.writeoffs, volumes: prevSummary.volumes }
      : await ledgerStats(settings.as_of, settings, new Set(out.topAccountIds));

  const fullSummary = {
    ...summary,
    history,
    ...stats,
    statsFor,
    unappliedPayments: unappliedPayments.length,
    unappliedAmount: unappliedPayments.reduce((a, p) => a + p.amount, 0),
    // Receipts the tool cannot place with any customer or invoice. While one is outstanding nothing sends on its own.
    unplaced: (() => {
      const ids = out.matches.filter((m) => m.how === "none").map((m) => m.payment_id);
      return { count: ids.length, amount: unappliedPayments.filter((p) => ids.includes(p.payment_id)).reduce((a, p) => a + p.amount, 0), ids };
    })(),
    topAccounts: out.topAccountIds.length,
    topAccountThreshold: out.topAccountThreshold,
    ticketsRead: tickets.length,
    ruleReads: ruleReads.length,
    aiReads: tickets.filter((t) => aiById.has(t.ticket_id)).length,
    readComparison: comparison,
    reader: { tag: readerTag(), stale: staleReads },
    personOnly: { thisWeek: personOnlyThisWeek, alertAt: settings.person_only_alert_per_week },
    disputes: disputeCounts(out.states, disputeRows, settings),
    reminders: reminderCounts(dueDrafts(out.states, settings), await getReminderRows(), settings),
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
