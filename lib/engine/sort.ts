import type {
  Contact,
  Customer,
  Invoice,
  InvoiceState,
  Payment,
  PaymentMatch,
  Settings,
  Stage,
  Ticket,
  TicketRead,
} from "../types";
import { addDays, daysBetween } from "./dates";
import { matchPayment } from "./match";

export type EngineInput = {
  settings: Settings;
  openInvoices: Invoice[];
  customers: Customer[];
  contacts: Contact[];
  unappliedPayments: Payment[];
  tickets: Ticket[];
  ticketReads: TicketRead[];
};

export type EngineOutput = {
  states: InvoiceState[];
  matches: PaymentMatch[];
  topAccountIds: string[];
  topAccountThreshold: number;
};

function money(n: number): string {
  return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

export function topAccounts(customers: Customer[], count: number): { ids: Set<string>; threshold: number } {
  const active = customers
    .filter((c) => c.status === "active")
    .sort((a, b) => (b.current_arr ?? 0) - (a.current_arr ?? 0));
  if (active.length === 0) return { ids: new Set(), threshold: 0 };
  const threshold = active[Math.min(count, active.length) - 1].current_arr ?? 0;
  // Ties at the cut-off are included: better one account too many than one too few.
  return {
    ids: new Set(active.filter((c) => (c.current_arr ?? 0) >= threshold).map((c) => c.customer_id)),
    threshold,
  };
}

function stageFor(dpd: number, s: Settings): Stage {
  if (dpd >= s.stage_days.final) return "45-day";
  if (dpd >= s.stage_days.second) return "21-day";
  if (dpd >= s.stage_days.first) return "7-day";
  if (dpd > 0) return "grace";
  if (dpd >= s.stage_days.courtesy) return "courtesy";
  return null;
}

export function runEngine(input: EngineInput): EngineOutput {
  const { settings: s, openInvoices, customers, contacts, unappliedPayments, tickets, ticketReads } = input;
  const custById = new Map(customers.map((c) => [c.customer_id, c]));
  const ticketById = new Map(tickets.map((t) => [t.ticket_id, t]));
  const openById = new Map(openInvoices.map((i) => [i.invoice_id, i]));
  const top = topAccounts(customers, s.top_account_count);

  // --- Payments that have landed but are not applied -----------------------
  const matches = unappliedPayments.map((p) => matchPayment(p, openInvoices, customers));
  const payById = new Map(unappliedPayments.map((p) => [p.payment_id, p]));
  const paidHold = new Map<string, PaymentMatch[]>();
  for (const m of matches) {
    for (const inv of m.candidates) {
      paidHold.set(inv, [...(paidHold.get(inv) ?? []), m]);
    }
  }

  // --- Ticket reads: disputes by invoice, escalations by customer ----------
  const disputeByInvoice = new Map<string, TicketRead[]>();
  const disputeByCustomer = new Map<string, TicketRead[]>();
  const holdByCustomer = new Map<string, TicketRead[]>();
  const lookbackStart = addDays(s.as_of, -s.hold_lookback_days);
  for (const r0 of ticketReads) {
    const t = ticketById.get(r0.ticket_id);
    if (!t) continue;
    const recent = t.created_at.slice(0, 10) >= lookbackStart;
    // A complaint that support has not closed counts as an escalation: nobody chases over it.
    const openComplaint = r0.is_complaint && !r0.is_dispute && (t.status === "open" || t.status === "pending");
    const r = openComplaint && !r0.hold_flags.includes("open complaint") ? { ...r0, hold_flags: [...r0.hold_flags, "open complaint"] } : r0;
    // A named invoice only counts if the customer wrote its number, or it already existed when they wrote.
    // The reader sometimes ties an old complaint to a newer invoice because it is the only one open.
    const named = r.is_dispute && r.invoice_ref ? r.invoice_ref : null;
    const namedInvoice = named ? openById.get(named) : undefined;
    const believable =
      named !== null &&
      (`${t.subject ?? ""} ${t.body ?? ""}`.includes(named) || (namedInvoice !== undefined && namedInvoice.issue_date <= t.created_at.slice(0, 10)));
    if (named && believable) {
      // Zendesk status is ignored here on purpose: most disputed invoices are marked solved and still unpaid.
      disputeByInvoice.set(named, [...(disputeByInvoice.get(named) ?? []), r]);
    } else if (r.is_dispute && t.customer_id && recent) {
      disputeByCustomer.set(t.customer_id, [...(disputeByCustomer.get(t.customer_id) ?? []), r]);
    }
    if (r.hold_flags.length > 0 && t.customer_id && recent) {
      holdByCustomer.set(t.customer_id, [...(holdByCustomer.get(t.customer_id) ?? []), r]);
    }
  }

  // A dispute over a recurring charge does not stop at one invoice. If the customer is disputing an
  // invoice and a later one of theirs is for exactly the same amount, the same charge is in question.
  const carried = new Map<string, { from: string; reads: TicketRead[] }>();
  for (const [disputedId, reads] of disputeByInvoice) {
    const disputed = openById.get(disputedId);
    if (!disputed) continue;
    for (const later of openInvoices) {
      if (later.customer_id === disputed.customer_id && later.invoice_id !== disputedId && later.amount === disputed.amount && later.issue_date > disputed.issue_date) {
        carried.set(later.invoice_id, { from: disputedId, reads });
      }
    }
  }

  // --- Billing contacts ------------------------------------------------------
  const contactsByCustomer = new Map<string, Contact[]>();
  for (const c of contacts) {
    contactsByCustomer.set(c.customer_id, [...(contactsByCustomer.get(c.customer_id) ?? []), c]);
  }

  const ticketInfo = (ids: string[]) =>
    ids.map((id) => {
      const t = ticketById.get(id);
      return { ticket_id: id, created: t?.created_at.slice(0, 10) ?? null, status: t?.status ?? null, subject: t?.subject ?? null, assignee: t?.assignee ?? null };
    });

  const states: InvoiceState[] = openInvoices.map((inv) => {
    const cust = custById.get(inv.customer_id);
    const dpd = daysBetween(inv.due_date, s.as_of);
    const isOverdue = inv.status === "overdue" || inv.status === "payment_failed";
    const isTop = top.ids.has(inv.customer_id);
    const stage = stageFor(dpd, s);
    const am = cust?.account_manager ?? "Unassigned";
    const custContacts = contactsByCustomer.get(inv.customer_id) ?? [];
    const billing = custContacts.filter((c) => c.status === "active" && /billing/i.test(c.role ?? ""));
    const stale = custContacts.filter((c) => c.status !== "active");
    const recipient = billing[0] ?? custContacts.find((c) => c.status === "active") ?? null;
    const custHolds = holdByCustomer.get(inv.customer_id) ?? [];

    const base = {
      invoice_id: inv.invoice_id,
      customer_id: inv.customer_id,
      stage,
      days_past_due: dpd,
      is_overdue: isOverdue,
      top_account: isTop,
      escalation: custHolds.length > 0,
    };
    const detail: Record<string, unknown> = {
      customer_name: cust?.name ?? inv.customer_name,
      amount: inv.amount,
      issue_date: inv.issue_date,
      due_date: inv.due_date,
      invoice_status: inv.status,
      invoice_type: inv.type,
      payment_method: inv.payment_method,
      plan: cust?.plan ?? null,
      arr: cust?.current_arr ?? null,
      account_manager: am,
      recipient: recipient
        ? { name: `${recipient.first_name ?? ""} ${recipient.last_name ?? ""}`.trim(), email: recipient.email }
        : null,
      stale_contacts: stale.map((c) => ({
        name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim(),
        email: c.email,
        status: c.status,
      })),
    };

    // 1. Money already arrived?
    const pm = paidHold.get(inv.invoice_id);
    if (pm && pm.length > 0) {
      const m = pm[0];
      const p = payById.get(m.payment_id)!;
      const received = `${money(p.amount)} received ${p.received_date} by ${p.method ?? "transfer"} from "${p.payer_name ?? "unknown payer"}"`;
      const confident = m.confidence === "confident";
      return {
        ...base,
        grp: "cash_to_apply",
        rule_id: "paid_check",
        reason: confident
          ? `${received}. ${m.how === "memo" ? "The memo names this invoice." : "Payer and amount match this invoice only."}`
          : m.confidence === "ambiguous"
            ? `${received}. It could be for ${m.candidates.length} invoices (${m.candidates.join(", ")}), so all are held until someone picks.`
            : `${received}. The amount does not match an invoice exactly, so every open invoice for this customer is held.`,
        owner: confident ? "Tool" : "AR Specialist",
        route: confident ? "Apply the payment in QuickBooks. No reminder." : "Pick which invoice the payment is for.",
        detail: {
          ...detail,
          payment_ids: pm.map((x) => x.payment_id),
          match_how: m.how,
          match_confidence: m.confidence,
          receipt: { payment_id: p.payment_id, received_date: p.received_date, amount: p.amount, method: p.method, payer_name: p.payer_name, memo: p.memo },
          candidates: m.candidates,
        },
      };
    }

    // 2. Escalation on the account? This outranks a dispute: a legal, regulator, chargeback or
    //    cancellation ticket goes to the Head of Support before anyone sends a corrected invoice.
    if (custHolds.length > 0) {
      const flags = [...new Set(custHolds.flatMap((h) => h.hold_flags))];
      // Lead with the most serious ticket: a real escalation before an open complaint.
      // Among those, a ticket support has not closed comes first, then the newest.
      const serious = custHolds
        .filter((h) => h.hold_flags.some((f) => f !== "open complaint"))
        .sort((a, b) => {
          const ta = ticketById.get(a.ticket_id);
          const tb = ticketById.get(b.ticket_id);
          const openA = ta && ta.status !== "solved" && ta.status !== "closed" ? 0 : 1;
          const openB = tb && tb.status !== "solved" && tb.status !== "closed" ? 0 : 1;
          return openA - openB || (tb?.created_at ?? "").localeCompare(ta?.created_at ?? "");
        });
      const first = serious[0] ?? custHolds[0];
      const alsoDisputed = disputeByInvoice.get(inv.invoice_id) ?? [];
      return {
        ...base,
        grp: "on_hold",
        rule_id: "escalation_check",
        reason:
          `Ticket ${first.ticket_id} (${ticketById.get(first.ticket_id)?.created_at.slice(0, 10)}, marked ${ticketById.get(first.ticket_id)?.status}) raises ${flags.join(" and ")}: "${
            first.trigger_sentence ?? (ticketById.get(first.ticket_id)?.body ?? "").replace(/\s+/g, " ").slice(0, 180)
          }"` +
          (alsoDisputed.length ? ` The invoice is also disputed in ${alsoDisputed.map((d) => d.ticket_id).join(", ")}.` : ""),
        owner: flags.some((f) => f !== "open complaint") ? "Head of Support" : am,
        route: flags.some((f) => f !== "open complaint")
          ? "Head of Support and the account manager agree when chasing can resume."
          : "Held while the complaint is open. Account manager says when chasing can resume.",
        detail: {
          ...detail,
          ticket_ids: [...new Set([...custHolds.map((h) => h.ticket_id), ...alsoDisputed.map((d) => d.ticket_id)])],
          tickets: ticketInfo([...new Set([...custHolds.map((h) => h.ticket_id), ...alsoDisputed.map((d) => d.ticket_id)])]),
          hold_flags: flags,
          also_disputed: alsoDisputed.length > 0,
          read_source: first.source,
        },
      };
    }

    // 3. Disputed in a ticket?
    const named = disputeByInvoice.get(inv.invoice_id) ?? [];
    // A billing dispute that names no invoice still holds the customer's invoices, unless the invoice was
    // issued more than 30 days after the ticket (by then it is a different bill).
    const unnamed = (disputeByCustomer.get(inv.customer_id) ?? []).filter((d) => {
      const dt = ticketById.get(d.ticket_id);
      return dt ? dt.created_at.slice(0, 10) >= addDays(inv.issue_date, -30) : false;
    });
    const carriedOver = named.length || unnamed.length ? undefined : carried.get(inv.invoice_id);
    const disputes = named.length ? named : unnamed.length ? unnamed : (carriedOver?.reads ?? []);
    if (disputes.length > 0) {
      const first = disputes[0];
      const t = ticketById.get(first.ticket_id);
      const claim = (first.claim_summary ?? t?.subject ?? "").replace(/\.$/, "");
      return {
        ...base,
        grp: "disputed",
        rule_id: "dispute_check",
        reason:
          `Ticket ${first.ticket_id} (${t?.created_at.slice(0, 10)}, marked ${t?.status}): ${claim}.` +
          (named.length
            ? ""
            : carriedOver
              ? ` The ticket disputes ${carriedOver.from}. This is a later invoice for the same amount, so the same charge is in question and it is held too.`
              : " The ticket does not name an invoice, so this one is held until the account manager confirms.") +
          (first.withholding ? " Customer says they will not pay until it is fixed." : ""),
        owner: am,
        route:
          inv.amount > s.credit_approval_limit
            ? "Account manager decides. Any credit above the limit goes to the VP Finance."
            : "Account manager decides.",
        detail: {
          ...detail,
          ticket_ids: disputes.map((d) => d.ticket_id),
          tickets: ticketInfo(disputes.map((d) => d.ticket_id)),
          hold_flags: [...new Set(custHolds.flatMap((h) => h.hold_flags))],
          read_source: first.source,
          claim_type: first.claim_type,
          withholding: first.withholding,
          invoice_named: named.length > 0,
          carried_from: carriedOver?.from ?? null,
          quote: first.trigger_sentence,
        },
      };
    }

    // 4. Failed card.
    if (inv.status === "payment_failed") {
      const daysLeft = s.writeoff_days - dpd;
      const urgent = daysLeft <= s.writeoff_warning_days;
      return {
        ...base,
        grp: "failed_card",
        rule_id: "failed_card",
        reason: `Card payment failed ${dpd} days ago. ${daysLeft <= 0 ? "Past the automatic write-off age." : `${daysLeft} days until automatic write-off.`}`,
        owner: "AR Specialist",
        route: urgent ? "Last card notice, and a call: write-off is close." : "Card notice with a link to update the card. A person sends it.",
        detail: { ...detail, days_to_writeoff: daysLeft, writeoff_warning: urgent },
      };
    }

    // 5. Not yet in the reminder window.
    if (stage === null) {
      return {
        ...base,
        grp: "not_due",
        rule_id: "not_due",
        reason: `Due ${inv.due_date}, in ${-dpd} days. Courtesy note goes ${-s.stage_days.courtesy} days before.`,
        owner: "Tool",
        route: "No action yet.",
        detail,
      };
    }

    // 6. Needs a person.
    const needs: string[] = [];
    if (isTop) needs.push(`top-${s.top_account_count} account (${money(cust?.current_arr ?? 0)} ARR)`);
    if (stage === "45-day") needs.push("final notice stage");
    if (dpd > s.escalate_after_days) needs.push(`${dpd} days overdue`);
    if (needs.length > 0) {
      const toDana = dpd > s.escalate_after_days;
      return {
        ...base,
        grp: "needs_person",
        rule_id: "person_check",
        reason: `A person reads this first: ${needs.join(", ")}.`,
        owner: toDana ? "VP Finance" : "AR Specialist",
        route: toDana ? "Escalated to the VP Finance." : "Draft prepared for review before sending.",
        detail: { ...detail, needs },
      };
    }

    // 7. Clear to chase.
    const auto = stage !== "grace" && s.auto_send_stages.includes(stage);
    return {
      ...base,
      grp: "clear_to_chase",
      rule_id: "clear",
      reason:
        stage === "grace"
          ? `${dpd} days past due. First reminder goes on day ${s.stage_days.first}.`
          : stage === "courtesy"
            ? `Due ${dpd === 0 ? "today" : `in ${-dpd} days`}. Courtesy note is due. No payment, dispute or complaint found.`
            : `${dpd} days past due. ${stage} reminder is due. No payment, dispute or complaint found.`,
      owner: stage === "grace" ? "Tool" : auto ? "Tool" : "AR Specialist",
      route: stage === "grace" ? "Waiting." : auto ? "Sends on its own." : "Draft prepared. Approve to send.",
      detail: { ...detail, auto_send: auto },
    };
  });

  return { states, matches, topAccountIds: [...top.ids], topAccountThreshold: top.threshold };
}
