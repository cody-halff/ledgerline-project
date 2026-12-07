/* Runs the engine straight off the CSV exports and prints the numbers the spec says the first run must reproduce. */
import { loadContacts, loadCustomers, loadInvoices, loadPayments, loadTickets } from "../lib/data-files";
import { DEFAULT_SETTINGS } from "../lib/settings";
import { runEngine } from "../lib/engine/sort";
import { readTicketByRule } from "../lib/engine/tickets";
import { summarise } from "../lib/engine/summary";
import type { TicketRead } from "../lib/types";

const invoices = loadInvoices();
const payments = loadPayments();
const tickets = loadTickets();
const open = invoices.filter((i) => ["open", "overdue", "payment_failed"].includes(i.status));
const unapplied = payments.filter((p) => !p.invoice_id);
const reads = tickets.map(readTicketByRule).filter((r): r is TicketRead => r !== null);
const out = runEngine({
  settings: DEFAULT_SETTINGS,
  openInvoices: open,
  customers: loadCustomers(),
  contacts: loadContacts(),
  unappliedPayments: unapplied,
  tickets,
  ticketReads: reads,
});
const sum = summarise(out.states);
console.log("open", sum.open, sum.openAmount, "| overdue", sum.overdue, sum.overdueAmount, "customers", sum.overdueCustomers);
console.table(sum.groups);
console.log("unapplied payments", unapplied.length, unapplied.reduce((a, p) => a + p.amount, 0));
console.table(out.matches.map((m) => ({ id: m.payment_id, how: m.how, conf: m.confidence, cand: m.candidates.join(","), proposed: m.proposed_invoice_id })));
console.log("top accounts", out.topAccountIds.length, "threshold", out.topAccountThreshold);
console.log("auto-send", sum.autoSend, "to approve", sum.toApprove, "person reads", sum.personRead);
const holds = reads.filter((r) => r.hold_flags.length > 0);
console.log("rule reads", reads.length, "disputes", reads.filter((r) => r.is_dispute).length, "hold-flag tickets", holds.length);
for (const h of holds) console.log(" ", h.ticket_id, h.hold_flags.join("+"), "|", (h.trigger_sentence ?? "").slice(0, 150));
for (const g of ["on_hold", "needs_person", "cash_to_apply"] as const) {
  console.log("\n" + g);
  for (const s of out.states.filter((x) => x.grp === g))
    console.log(" ", s.invoice_id, s.detail.customer_name, s.detail.amount, "dpd", s.days_past_due, s.stage, "|", s.reason.slice(0, 140));
}
console.log("\nstages in clear_to_chase", JSON.stringify(out.states.filter((x) => x.grp === "clear_to_chase").reduce((a: Record<string, number>, x) => ((a[String(x.stage)] = (a[String(x.stage)] ?? 0) + 1), a), {})));
console.log("failed cards near write-off", out.states.filter((x) => x.grp === "failed_card" && x.detail.writeoff_warning).map((x) => `${x.invoice_id} ${x.detail.customer_name} ${x.detail.days_to_writeoff}d`).join("; "));
