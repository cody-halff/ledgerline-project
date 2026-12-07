/**
 * Audit of the rule and calculation code against cases with known answers.
 * Run: npx tsx scripts/audit.ts   (needs no database and no API key)
 */
import { arithmeticFor, clockDeadline, recurrence, workOut, type Contract } from "../lib/disputes";
import { combine } from "../lib/reader";
import type { BriefRead } from "../lib/ai/brief";
import { emailStatus } from "../lib/email";
import { loadContacts, loadCustomers, loadInvoices, loadPayments, loadTickets } from "../lib/data-files";
import { matchPayment } from "../lib/engine/match";
import { runEngine } from "../lib/engine/sort";
import { readTicketByRule } from "../lib/engine/tickets";
import { classify, dueDrafts, reminderCounts, stageReadiness, type ReminderRow } from "../lib/reminders";
import { DEFAULT_SETTINGS, isPlaceholderLink } from "../lib/settings";
import { buildDraft, CARD_TEMPLATES, cardStageFor, cardTemplate, cardWordingCautions, cardWordingProblems, isCardStage, TEMPLATES } from "../lib/templates";
import { ledgerFigures } from "../lib/engine/ledger";
import { summarise } from "../lib/engine/summary";
import { buildTargets, weeklyNote } from "../lib/targets";
import type { Customer, Invoice, InvoiceState, Payment, Settings, Ticket, TicketRead } from "../lib/types";
import { detectKind } from "../lib/upload";

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed += 1;
  else failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${ok || !detail ? "" : `  -> ${detail}`}`);
}
const eq = (name: string, got: unknown, want: unknown) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// ---------- 1. The sort, on the data room files with keyword reads
const s: Settings = { ...DEFAULT_SETTINGS };
const invoices = loadInvoices() as unknown as Invoice[];
const open = invoices.filter((i) => ["open", "overdue", "payment_failed"].includes(i.status));
const customers = loadCustomers() as unknown as Customer[];
const contacts = loadContacts();
const payments = loadPayments() as unknown as Payment[];
const unapplied = payments.filter((p) => !p.invoice_id);
const custIds = new Set(open.map((i) => i.customer_id));
const tickets = (loadTickets() as unknown as Ticket[]).filter((t) => t.customer_id && custIds.has(t.customer_id));
const reads = tickets.map(readTicketByRule).filter((r): r is TicketRead => r !== null);
const out = runEngine({ settings: s, openInvoices: open, customers, contacts: contacts as never, unappliedPayments: unapplied, tickets, ticketReads: reads });

eq("sort: every open invoice gets exactly one state", out.states.length, open.length);
eq("sort: no invoice appears twice", new Set(out.states.map((x) => x.invoice_id)).size, open.length);
const total = out.states.reduce((a, x) => a + Number(x.detail.amount), 0);
eq("sort: amounts add up to open AR", Math.round(total), 1430632);
const overdue = out.states.filter((x) => x.is_overdue);
eq("sort: overdue count and amount match the AR aging file", [overdue.length, Math.round(overdue.reduce((a, x) => a + Number(x.detail.amount), 0))], [54, 633245]);
check("sort: overdue means past the due date", out.states.every((x) => x.is_overdue === x.days_past_due > 0));
check("sort: nothing in Not due is overdue", out.states.filter((x) => x.grp === "not_due").every((x) => !x.is_overdue));
check("sort: every failed-card invoice has status payment_failed", out.states.filter((x) => x.grp === "failed_card").every((x) => x.detail.invoice_status === "payment_failed"));
check("sort: no top account is in Clear to chase", out.states.filter((x) => x.grp === "clear_to_chase").every((x) => !x.top_account));
check("sort: every state has a reason, an owner and a next step", out.states.every((x) => x.reason && x.owner && x.route));
const held = new Set(out.matches.flatMap((m) => m.candidates));
check("sort: every invoice a receipt could be for is in Cash to apply", [...held].every((id) => out.states.find((x) => x.invoice_id === id)?.grp === "cash_to_apply"));
eq("sort: precedence. A paid-looking invoice outranks a dispute on it", out.states.filter((x) => x.grp === "cash_to_apply").length, held.size);
eq("sort: top accounts", out.topAccountIds.length >= 50, true);

// A dispute the reader ties to an invoice that did not exist when the ticket was written must not hold it.
{
  const later = out.states.find((x) => x.grp === "failed_card")!;
  const ticket: Ticket = { ticket_id: "T-OLD", created_at: "2026-01-05 09:00", customer_id: later.customer_id, subject: "Billed twice", body: "You billed us twice.", category: null, priority: null, assignee: null, status: "solved" } as unknown as Ticket;
  const read: TicketRead = { ticket_id: "T-OLD", is_dispute: true, withholding: false, invoice_ref: later.invoice_id, claim_type: "duplicate_charge", claim_summary: "Billed twice", is_complaint: true, hold_flags: [], trigger_sentence: null, source: "ai" };
  const again = runEngine({ settings: s, openInvoices: open, customers, contacts: contacts as never, unappliedPayments: unapplied, tickets: [...tickets, ticket], ticketReads: [...reads, read] });
  eq("sort: an old ticket tied to a newer invoice does not make it disputed", again.states.find((x) => x.invoice_id === later.invoice_id)?.grp, "failed_card");
  const written: Ticket = { ...ticket, ticket_id: "T-NUM", body: `${later.invoice_id} is wrong.` } as Ticket;
  const again2 = runEngine({ settings: s, openInvoices: open, customers, contacts: contacts as never, unappliedPayments: unapplied, tickets: [...tickets, written], ticketReads: [...reads, { ...read, ticket_id: "T-NUM" }] });
  eq("sort: but if the customer wrote the invoice number, it is disputed", again2.states.find((x) => x.invoice_id === later.invoice_id)?.grp, "disputed");
}

// stages
const stageOf = (dpd: number) => out.states.find((x) => x.days_past_due === dpd && (x.grp === "clear_to_chase" || x.grp === "needs_person"))?.stage;
check("stage: 7 to 20 days late is the first reminder", [7, 12, 20].every((d) => stageOf(d) === undefined || stageOf(d) === "7-day"));
check("stage: 1 to 6 days late waits (grace)", [1, 3, 6].every((d) => stageOf(d) === undefined || stageOf(d) === "grace"));
check("stage: 5 days before due to the due date is the courtesy note", [-5, -2, 0].every((d) => stageOf(d) === undefined || stageOf(d) === "courtesy"));

// ---------- 2. Payment matching
const inv = (id: string, cust: string, amount: number, due = "2026-10-01"): Invoice => ({ invoice_id: id, customer_id: cust, customer_name: null, type: "subscription", issue_date: "2026-09-01", due_date: due, amount, status: "overdue", paid_date: null, payment_method: "ach" });
const cust = (id: string, name: string) => ({ customer_id: id, name }) as unknown as Customer;
const pay = (o: Partial<Payment>): Payment => ({ payment_id: "P1", received_date: "2026-10-20", amount: 1000, method: "ach", payer_name: null, memo: null, applied_date: null, invoice_id: null, ...o }) as Payment;
const cs = [cust("C1", "Acme Consulting Group"), cust("C2", "Borealis Legal LLP")];
const os = [inv("INV-00001", "C1", 1000), inv("INV-00002", "C1", 2500), inv("INV-00003", "C2", 1000)];
let m = matchPayment(pay({ payer_name: "ACME CONSULTING GROUP", amount: 1000 }), os, cs);
eq("match: payer and exact amount, one invoice", [m.confidence, m.proposed_invoice_id], ["confident", "INV-00001"]);
m = matchPayment(pay({ payer_name: "Nobody Known Ltd", memo: "payment INV-00002", amount: 2500 }), os, cs);
eq("match: memo names the invoice and the amount agrees", [m.confidence, m.proposed_invoice_id], ["confident", "INV-00002"]);
m = matchPayment(pay({ payer_name: "Acme Consulting Group", amount: 777 }), os, cs);
check("match: right payer, odd amount holds all that customer's invoices and proposes none", m.proposed_invoice_id === null && m.candidates.includes("INV-00001") && m.candidates.includes("INV-00002") && !m.candidates.includes("INV-00003"), JSON.stringify(m));
m = matchPayment(pay({ payer_name: "ACME CONSULT", amount: 1000 }), os, cs);
check("match: a cut-off payer name still finds the customer", m.candidates.includes("INV-00001"), JSON.stringify(m));
m = matchPayment(pay({ payer_name: "Zzz Holdings", amount: 1000 }), os, cs);
check("match: unknown payer with a matching amount holds every invoice of that amount and proposes none", m.proposed_invoice_id === null && m.candidates.includes("INV-00001") && m.candidates.includes("INV-00003"), JSON.stringify(m));
m = matchPayment(pay({ payer_name: "Zzz Holdings", amount: 123.45 }), os, cs);
eq("match: unknown payer and no matching amount holds nothing", m.candidates.length, 0);

// ---------- 3. Dispute arithmetic
const contract: Contract = { customer_id: "C1", term_start: "2026-08-27", term_end: "2027-08-26", plan: "Enterprise", seats: 46, price_per_seat_per_month: 88, platform_fee: 12000, arr: 60576, change_type: "expansion" };
const older: Contract = { ...contract, term_start: "2025-08-27", term_end: "2026-08-26", seats: 39 };
const a = arithmeticFor([older, contract], { issue_date: "2026-08-27", amount: 60576, months: 12 });
eq("dispute: picks the contract term in force on the issue date", a?.seats, 46);
eq("dispute: contract arithmetic", [a?.seatCharge, a?.platformFee, a?.expected, a?.matches], [48576, 12000, 60576, true]);
const q = arithmeticFor([{ ...contract, seats: 31, price_per_seat_per_month: 68, platform_fee: 0 }], { issue_date: "2026-08-27", amount: 6324, months: 3 });
eq("dispute: a quarterly invoice is three months of seats", [q?.expected, q?.matches], [6324, true]);
const base: BriefRead = { customer_position: "", asks_for: "corrected_invoice", basis: "other", seats_claimed: 0, seats_to_remove: 0, discount_percent: 0, discount_months: 0, fee_named: "", record_conflicts: [], to_check: [] };
let w = workOut({ ...base, seats_claimed: 38 }, a, 60576, "INV-25787 shows 62 seats against 38 actual people.");
eq("dispute: credit for a claimed seat count", [w.credit, w.corrected], [8448, 52128]);
w = workOut({ ...base, seats_claimed: 38 }, a, 60576, "we have fewer people now");
eq("dispute: a number the customer did not write is ignored", w.credit, null);
w = workOut({ ...base, seats_to_remove: 3 }, { ...a!, seats: 28 }, 41568, "includes 3 seats for people who left");
eq("dispute: credit for seats to remove", w.credit, 3168);
w = workOut({ ...base, discount_percent: 50, discount_months: 3 }, a, 46848, "offered us 50% off for three months");
eq("dispute: percentage discount over some of the months (three written as a word)", w.credit, 5856);
w = workOut({ ...base, discount_percent: 15 }, { ...a!, months: 1 }, 1224, "includes a 15% multi-year discount");
eq("dispute: percentage discount on a one-month invoice", w.credit, 183.6);
w = workOut({ ...base, asks_for: "void_invoice" }, a, 26112, "Void it please.");
eq("dispute: a request to void puts the whole invoice at stake and gives no credit figure", [w.credit, w.atStake], [null, 26112]);
w = workOut({ ...base, seats_claimed: 60 }, a, 60576, "we have 60 people");
eq("dispute: a claimed seat count above the contract gives no credit", w.credit, null);
w = workOut({ ...base, seats_claimed: 38 }, null, 60576, "38 people");
eq("dispute: no contract on record means no credit figure", w.credit, null);

// ---------- 4. The three-day clock
const iso = (d: Date) => d.toISOString().slice(0, 10);
eq("clock: three working days from a Monday is Thursday", iso(clockDeadline("2026-12-07T15:00:00Z", 3)), "2026-12-10");
eq("clock: three working days from a Thursday skips the weekend", iso(clockDeadline("2026-12-10T15:00:00Z", 3)), "2026-12-15");
eq("clock: from a Saturday counts Monday as day one", iso(clockDeadline("2026-12-12T15:00:00Z", 3)), "2026-12-16");

// ---------- 5. Reminder drafts
const dueAll = dueDrafts(out.states, s);
check("drafts: only for chaseable invoices and failed cards", dueAll.length > 0 && dueAll.every((d) => ["clear_to_chase", "needs_person", "failed_card"].includes(d.state.grp)));
check("drafts: a failed card only ever gets a card notice, and nothing else gets one", dueAll.every((d) => (d.state.grp === "failed_card") === isCardStage(d.draft.stage)));
check("drafts: all of them, card notices included, have no unfilled fields", dueAll.every((d) => !/\{\{/.test(d.draft.subject + d.draft.body)));
// The reminder checks below are about the four Ledgerline templates.
const due = dueAll.filter((d) => !isCardStage(d.draft.stage));
check("drafts: no unfilled template fields", due.every((d) => !/\{\{/.test(d.draft.subject + d.draft.body)), due.find((d) => /\{\{/.test(d.draft.subject + d.draft.body))?.draft.invoice_id);
check("drafts: each names its invoice and states its amount", due.every((d) => (d.draft.subject + d.draft.body).includes(d.draft.invoice_id) && d.draft.body.includes(d.draft.amount_text)));
check("drafts: no recipient is a contact who has left", due.every((d) => !((d.state.detail.stale_contacts as { name: string }[]) ?? []).some((c) => c.name === d.draft.to_name)));
check("drafts: grace-period and not-due invoices get none", out.states.filter((x) => x.stage === "grace" || x.stage === null).every((x) => buildDraft(x, s) === null));
const fake = (stage: string, amount: number): InvoiceState => ({ ...due[0].state, invoice_id: "INV-99999", stage: stage as never, detail: { ...due[0].state.detail, amount, due_date: "2026-10-14" } });
for (const stage of Object.keys(TEMPLATES)) {
  const d = buildDraft(fake(stage, 1234.5), s)!;
  check(`drafts: ${stage} template fills completely`, !/\{\{/.test(d.subject + d.body) && d.body.includes("$1,234.50") && (d.subject + d.body).includes("INV-99999"), d.subject);
}
eq("drafts: the final notice carries a caution", Boolean(buildDraft(fake("45-day", 100), s)?.caution), true);
eq("drafts: other stages carry none", buildDraft(fake("7-day", 100), s)?.caution, null);

// ---------- 6. Gap rule and counts
const row = (o: Partial<ReminderRow>): ReminderRow => ({ invoice_id: "X", stage: "7-day", status: "sent", to_name: null, to_email: null, subject: "", body: "", edited: false, tone: null, sent_at: "2026-10-28T12:00:00Z", delivery: "own_mail", automatic: false, ...o });
const first = due.find((d) => d.draft.stage === "7-day")!;
const id = first.draft.invoice_id;
let c = classify([first], [], s)[0];
eq("gap: nothing sent means to send", c.status, "to_send");
c = classify([first], [row({ invoice_id: id, stage: "7-day" })], s)[0];
eq("gap: the same stage already sent means sent", c.status, "sent");
c = classify([first], [row({ invoice_id: id, stage: "courtesy", sent_at: "2026-10-28T12:00:00Z" })], s)[0];
eq("gap: another reminder 3 days ago means waiting until day 7", [c.status, c.notBefore], ["waiting", "2026-11-04"]);
c = classify([first], [row({ invoice_id: id, stage: "courtesy", sent_at: "2026-10-20T12:00:00Z" })], s)[0];
eq("gap: another reminder 11 days ago means to send", c.status, "to_send");
c = classify([first], [row({ invoice_id: id, stage: "unknown", delivery: "before_tool", sent_at: "2026-10-27T12:00:00Z" })], s)[0];
eq("gap: a hand-sent email with no stage still starts the gap", c.status, "waiting");
c = classify([first], [row({ invoice_id: id, stage: "7-day", status: "skipped" })], s)[0];
eq("gap: marked not to send means skipped", c.status, "skipped");
c = classify([first], [row({ invoice_id: "INV-OTHER", stage: "courtesy" })], s)[0];
eq("gap: a reminder on a different invoice does not count", c.status, "to_send");
const counts = reminderCounts(due, [row({ invoice_id: id, stage: "7-day" }), row({ invoice_id: "Z", stage: "unknown", delivery: "before_tool" })], s);
eq("counts: sent excludes history loaded from before the tool", [counts.sent, counts.beforeTool, counts.toSend], [1, 1, due.length - 1]);

// ---------- 7. Readiness for automatic sending
const ctx = { spotMisses: 0, historyLoaded: true, feedFresh: true };
const many = (n: number, o: Partial<ReminderRow> = {}) => Array.from({ length: n }, (_, i) => row({ invoice_id: `I${i}`, stage: "courtesy", sent_at: "2026-11-02T12:00:00Z", ...o }));
eq("ready: nothing reviewed is not ready", stageReadiness("courtesy", [], s, ctx).ready, false);
eq("ready: 30 reviewed over 10+ days with no edits is ready", stageReadiness("courtesy", many(30), s, ctx).ready, true);
eq("ready: 29 is not enough", stageReadiness("courtesy", many(29), s, ctx).ready, false);
eq("ready: automatic sends do not count as reviewed", stageReadiness("courtesy", many(30, { automatic: true }), s, ctx).ready, false);
eq("ready: too many edited blocks it", stageReadiness("courtesy", [...many(27), ...many(3, { edited: true })], s, ctx).ready, false);
eq("ready: one stop for a missed payment blocks it", stageReadiness("courtesy", [...many(30), row({ invoice_id: "S", stage: "courtesy", status: "skipped", skip_reason: "already_paid" })], s, ctx).ready, false);
eq("ready: a stop because the customer asked for time does not", stageReadiness("courtesy", [...many(30), row({ invoice_id: "S", stage: "courtesy", status: "skipped", skip_reason: "customer_asked" })], s, ctx).ready, true);
eq("ready: a spot-check miss blocks it", stageReadiness("courtesy", many(30), s, { ...ctx, spotMisses: 1 }).ready, false);
eq("ready: no reminder history blocks it", stageReadiness("courtesy", many(30), s, { ...ctx, historyLoaded: false }).ready, false);
eq("ready: a stale bank file blocks it", stageReadiness("courtesy", many(30), s, { ...ctx, feedFresh: false }).ready, false);
eq("ready: sends at another stage do not count", stageReadiness("7-day", many(30), s, ctx).ready, false);
eq("ready: history loaded from before the tool does not count", stageReadiness("courtesy", many(30, { delivery: "before_tool" }), s, ctx).ready, false);
eq("ready: 30 reviewed today is too soon", stageReadiness("courtesy", many(30, { sent_at: new Date().toISOString() }), s, ctx).ready, false);

// ---------- 8. File recognition
eq("upload: bank receipts", detectKind(["payment_id", "received_date", "amount", "method", "payer_name", "memo", "applied_date", "invoice_id"]), "payments");
eq("upload: invoice ledger", detectKind(["invoice_id", "customer_id", "customer_name", "type", "issue_date", "due_date", "service_period_months", "amount", "currency", "status", "paid_date", "payment_method"]), "invoices");
eq("upload: support tickets", detectKind(["ticket_id", "created_at", "customer_id", "customer_name", "subject", "body", "status"]), "tickets");
eq("upload: customers", detectKind(["customer_id", "name", "website", "plan", "status"]), "customers");
eq("upload: contacts", detectKind(["contact_id", "customer_id", "first_name", "last_name", "email", "role", "status"]), "contacts");
eq("upload: AR tracker (invoice, date, stage)", detectKind(["Invoice", "Date", "Stage"]), "reminder_history");
eq("upload: sent-folder export (to, subject, date sent)", detectKind(["To", "Subject", "Date Sent"]), "reminder_history");
eq("upload: the AR aging export is not mistaken for anything", detectKind(["invoice_id", "customer_id", "customer_name", "plan", "issue_date", "due_date", "amount", "days_past_due", "bucket", "status"]), "invoices");
eq("upload: contracts are refused, not guessed", detectKind(["customer_id", "term_start", "term_end", "plan", "seats", "price_per_seat_per_month", "platform_fee", "arr"]), null);
eq("upload: an unrelated file is refused", detectKind(["foo", "bar"]), null);
eq("upload: the raw bank layout Maya described is refused until its columns are mapped", detectKind(["date", "description", "amount", "reference", "running balance"]), null);

// ---------- 9. Email safety
const env = { ...process.env };
delete process.env.RESEND_API_KEY;
delete process.env.EMAIL_FROM;
delete process.env.TEST_INBOX;
eq("email: no service means not ready", emailStatus("test").ready, false);
process.env.RESEND_API_KEY = "x";
eq("email: service but no test inbox means not ready", emailStatus("test").ready, false);
process.env.TEST_INBOX = "t@example.com";
eq("email: test mode is ready and not live", [emailStatus("test").ready, emailStatus("test").live], [true, false]);
eq("email: the live setting alone does not make it live", emailStatus("live").live, false);
process.env.EMAIL_FROM = "ar@example.com";
eq("email: a sender address alone does not make it live", emailStatus("test").live, false);
eq("email: live needs both the setting and a sender address", emailStatus("live").live, true);
process.env = env;

// ---------- 10. Settings
check("settings: no default is null (the settings table refuses nulls, which broke Reload)", Object.entries(DEFAULT_SETTINGS).every(([, v]) => v !== null && v !== undefined), Object.entries(DEFAULT_SETTINGS).filter(([, v]) => v === null || v === undefined).map(([k]) => k).join(", "));

eq("pay link: the data room placeholder is recognised, a real address is not", [isPlaceholderLink(DEFAULT_SETTINGS.payment_link_base), isPlaceholderLink(""), isPlaceholderLink("https://pay.ledgerline.com/i/")], [true, true, false]);

// ---------- 11. A disputed charge that repeats
{
  const base = out.states.find((x) => x.grp === "clear_to_chase")!;
  const later = open.find((i) => i.invoice_id === base.invoice_id)!;
  const earlier: Invoice = { ...later, invoice_id: "INV-EARLY", issue_date: "2026-06-01", due_date: "2026-07-01", status: "overdue" };
  const other: Invoice = { ...later, invoice_id: "INV-OTHER", amount: later.amount + 100, issue_date: "2026-10-20", due_date: "2026-11-19", status: "open" };
  const ticket = { ticket_id: "T-REC", created_at: "2026-07-10 09:00", customer_id: later.customer_id, subject: "Discount missing", body: "INV-EARLY has no discount applied.", category: null, priority: null, assignee: null, status: "solved" } as unknown as Ticket;
  const read: TicketRead = { ticket_id: "T-REC", is_dispute: true, withholding: false, invoice_ref: "INV-EARLY", claim_type: "discount_not_applied", claim_summary: "Discount missing", is_complaint: true, hold_flags: [], trigger_sentence: null, source: "ai" };
  const r = runEngine({ settings: s, openInvoices: [...open, earlier, other], customers, contacts: contacts as never, unappliedPayments: unapplied, tickets: [...tickets, ticket], ticketReads: [...reads, read] });
  const st = (id: string) => r.states.find((x) => x.invoice_id === id);
  eq("recurring: the invoice the customer names is disputed", st("INV-EARLY")?.grp, "disputed");
  eq("recurring: a later invoice for the same amount is held with it", [st(later.invoice_id)?.grp, st(later.invoice_id)?.detail.carried_from], ["disputed", "INV-EARLY"]);
  eq("recurring: a later invoice for a different amount is not", st("INV-OTHER")?.grp === "disputed", false);
  const r2 = runEngine({ settings: s, openInvoices: [...open, { ...earlier, issue_date: "2026-10-28" }], customers, contacts: contacts as never, unappliedPayments: unapplied, tickets: [...tickets, { ...ticket, created_at: "2026-10-29 09:00" } as Ticket], ticketReads: [...reads, read] });
  eq("recurring: an earlier invoice for the same amount is not held", r2.states.find((x) => x.invoice_id === later.invoice_id)?.grp, "clear_to_chase");
}
{
  const a = { plan: "Growth", seats: 12, price: 102, months: 1, seatCharge: 1224, platformFee: 0, expected: 1224, invoiced: 1224, matches: true, term: "2026-09-04 to 2027-09-03", change: "renewal" };
  const ledger = [
    { invoice_id: "A", issue_date: "2026-08-04", amount: 1224, status: "paid" },
    { invoice_id: "B", issue_date: "2026-09-04", amount: 1224, status: "overdue" },
    { invoice_id: "C", issue_date: "2026-10-04", amount: 1224, status: "open" },
  ];
  eq("recurring credit: 15% of a monthly invoice is counted across the 12 invoices of the term", recurrence({ credit: 183.6, arithmetic: a }, { invoice_id: "B", amount: 1224 }, ledger), { everyMonths: 1, inTerm: 12, termCredit: 2203.2, issued: 2, issuedCredit: 367.2, paid: 0 });
  eq("recurring credit: an annual invoice does not repeat", recurrence({ credit: 500, arithmetic: { ...a, months: 12 } }, { invoice_id: "B", amount: 1224 }, ledger), null);
  eq("recurring credit: no figure when the credit could not be worked out", recurrence({ credit: null, arithmetic: a }, { invoice_id: "B", amount: 1224 }, ledger), null);
}

// ---------- 12. Two reads of one ticket
{
  const one: TicketRead = { ticket_id: "T1", is_dispute: false, withholding: false, invoice_ref: null, claim_type: null, claim_summary: null, is_complaint: false, hold_flags: [], trigger_sentence: null, source: "ai" };
  const two: TicketRead = { ...one, is_dispute: true, invoice_ref: "INV-1", hold_flags: ["chargeback"], claim_summary: "Charged twice" };
  const same = combine(one, { ...one });
  eq("two reads: the same answer twice is stored unchanged and marked as agreeing", [same.agrees, same.is_dispute, same.hold_flags], [true, false, []]);
  const differ = combine(one, two);
  eq("two reads: different answers are marked, and the hold either read found is kept", [differ.agrees, differ.is_dispute, differ.invoice_ref, differ.hold_flags], [false, true, "INV-1", ["chargeback"]]);
  eq("two reads: both answers are recorded for the person who decides", differ.second, { first: "nothing", second: "dispute of INV-1, chargeback" });
  eq("two reads: order does not change what is held", [combine(two, one).is_dispute, combine(two, one).hold_flags], [true, ["chargeback"]]);
}
{
  const all = loadTickets() as unknown as Ticket[];
  const flagged = all.filter((t) => { const r = readTicketByRule(t); return r !== null && (r.is_dispute || r.hold_flags.length > 0); });
  eq("reader set: keyword rules flag 24 tickets, 6 of them from customers with nothing open", [flagged.length, flagged.filter((t) => !t.customer_id || !custIds.has(t.customer_id)).length], [24, 6]);
}

// ---------- 13. Failed-card notices
{
  const failed = out.states.filter((x) => x.grp === "failed_card");
  const drafts = failed.map((x) => ({ x, d: buildDraft(x, s) }));
  const expected = (x: InvoiceState) => {
    const left = s.writeoff_days - x.days_past_due;
    return left <= 0 || x.days_past_due < s.card_notice_after_days ? null : left <= s.writeoff_warning_days ? "card-last" : "card";
  };
  check("card notice: each failed card gets the right notice, or none in the first days and past the write-off age", drafts.every(({ x, d }) => (d?.stage ?? null) === expected(x)));
  const made = drafts.flatMap(({ d }) => (d ? [d] : []));
  check("card notice: some are due on the data room records", made.length > 0, `${made.length}`);
  check("card notice: every field is filled in", made.every((d) => !/\{\{/.test(d.subject + d.body) && d.body.includes(d.invoice_id) && d.body.includes(d.amount_text)));
  check("card notice: the wording makes no threat", Object.values(CARD_TEMPLATES).every((t) => !/suspend|collections agency|legal|terminate|final notice/i.test(t.subject + t.body)));
  eq("card notice: stage boundaries", [cardStageFor(2, s), cardStageFor(3, s), cardStageFor(135, s), cardStageFor(136, s), cardStageFor(149, s), cardStageFor(150, s)], [null, "card", "card", "card-last", "card-last", null]);
  check("card notice: never marked for automatic sending", failed.every((x) => x.detail.auto_send !== true));
  const due = dueDrafts(out.states, s);
  const cards = due.filter((x) => isCardStage(x.draft.stage)).length;
  eq("card notice: listed with the reminders", cards, made.length);
  const before = reminderCounts(due, [], s);
  const after = reminderCounts(due, [], { ...s, card_notice_approved: "yes" });
  eq("card notice: not counted as work to do until the wording is approved", [before.cardAwaitingApproval, after.toSend - before.toSend, after.cardAwaitingApproval], [made.length, made.length, 0]);
}

{
  const own = { subject: "Card declined: invoice {{invoice_number}}", body: "Hello {{first_name}}, we could not take {{amount}}. Pay here: {{payment_link}}" };
  const edited: Settings = { ...s, card_wording: { card: own } };
  const state = out.states.find((x) => x.grp === "failed_card" && cardStageFor(x.days_past_due, s) === "card")!;
  const d = buildDraft(state, edited)!;
  check("card wording: the VP Finance's edit is what gets drafted, filled in", d.subject === `Card declined: invoice ${state.invoice_id}` && d.body.includes(d.amount_text) && !/\{\{/.test(d.body));
  eq("card wording: the other notice keeps the tool's draft", cardTemplate("card-last", edited).edited, false);
  eq("card wording: acceptable wording has no problems", cardWordingProblems(own), []);
  check("card wording: dropping the invoice number, amount or pay link is refused", cardWordingProblems({ subject: "Card declined", body: "Please pay." }).length === 3);
  check("card wording: a field the tool cannot fill is refused", cardWordingProblems({ ...own, body: `${own.body} {{account_manager}}` }).some((p) => p.includes("{{account_manager}}")));
  check("card wording: empty wording is refused", cardWordingProblems({ subject: " ", body: "" }).length > 0);
  eq("card wording: a threat is flagged for the approver", cardWordingCautions({ subject: "x", body: "We will suspend your access and take legal action." }), ["suspend", "legal action"]);
  eq("card wording: the tool's own drafts raise no caution", Object.values(CARD_TEMPLATES).flatMap((t) => cardWordingCautions(t)), []);
  check("card wording: the tool's own drafts pass the same checks", Object.values(CARD_TEMPLATES).every((t) => cardWordingProblems(t).length === 0));
}

// ---------- 14. Yearly figures and the targets
{
  const top = new Set(out.topAccountIds);
  const receipts = payments.filter((p) => p.method !== "card" && p.received_date > "2025-10-31" && p.received_date <= s.as_of).length;
  const f = ledgerFigures(invoices as never, receipts, s.as_of, s, top);
  eq("ledger: card write-offs in the last full year", f.writeoffs.lastYear, { invoices: 47, amount: 71995 });
  check("ledger: write-offs are all card invoices", invoices.filter((i) => i.status === "written_off").every((i) => i.payment_method === "card"));
  const v = f.volumes;
  check("ledger: each later stage has fewer reminders than the one before", v.courtesy > v.first && v.first > v.second && v.second > v.final && v.final > 0, JSON.stringify(v));
  check("ledger: person-only reminders are at least the second and final ones", v.personOnly >= Math.round((v.second + v.final) * 10) / 10 - 0.11 && v.personOnly <= v.courtesy + v.first + v.second + v.final);
  const summary = { ...summarise(out.states), history: [], ...f, review: { threshold: 5000, toReview: 14, toReviewAmount: 0, confirmed: 0, rejected: 0 }, personOnly: { thisWeek: 2, alertAt: 10 } };
  const run = { id: 1, started_at: "", finished_at: "", as_of: s.as_of, feed_date: s.as_of, summary } as never;
  const t = buildTargets({ run, settings: s, states: out.states, reminders: [], disputes: [], timeLog: [], weeksOfTickets: 17.5, now: Date.parse("2026-12-07T12:00:00Z") });
  eq("targets: today's hours are the COO's breakdown", t.hours.today, 16);
  check("targets: the estimate meets the 70% target, with and without full review", t.hours.steady <= 4.8 && t.hours.review <= 4.8 && t.hours.review >= t.hours.steady, `${t.hours.review} / ${t.hours.steady}`);
  eq("targets: hours are marked as an estimate until time is logged", t.score[0].status, "Estimate");
  const logged = buildTargets({ run, settings: s, states: out.states, reminders: [], disputes: [], timeLog: [{ replies: 60, chasing: 30 }], weeksOfTickets: 17.5 });
  eq("targets: logged reply time replaces the assumption and can fail the target", [logged.hours.logged?.minutes, logged.score[0].status], [90, "Off track"]);
  eq("targets: the overdue pieces add up to all overdue", Math.round(t.overdue.path.reduce((a, p) => a + p.overdue, 0)), 633245);
  const miss: ReminderRow = { invoice_id: "X", stage: "7-day", status: "skipped", to_name: null, to_email: null, subject: "", body: "", edited: false, tone: null, sent_at: "2026-12-06T10:00:00Z", skip_reason: "already_paid" };
  const withMiss = buildTargets({ run, settings: s, states: out.states, reminders: [miss], disputes: [], timeLog: [], weeksOfTickets: 17.5 });
  eq("targets: a reminder stopped because the tool missed a payment fails that condition", [t.score[2].status, withMiss.score[2].status], ["Met", "Off track"]);
  const note = weeklyNote(t, "https://example.test");
  check("weekly note: carries every target, the overdue figure and the card write-offs", t.score.every((r) => note.body.includes(r.target)) && note.body.includes("$633,245") && note.body.includes("$71,995"));
  check("weekly note: plain text with no unfilled values", !/undefined|NaN|null|\{\{/.test(note.subject + note.body));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => ` - ${f}`).join("\n"));
  process.exit(1);
}
