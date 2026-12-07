import { notFound } from "next/navigation";
import { DataTable, type Column, type Row } from "@/components/DataTable";
import { Shell } from "@/components/Shell";
import { pct, usd } from "@/lib/format";
import { GROUP_STYLE, isGroup } from "@/lib/groups";
import { getLatestRun, getStates } from "@/lib/read";
import { isReminderStage } from "@/lib/templates";
import type { Group, InvoiceState } from "@/lib/types";

export const dynamic = "force-dynamic";

type D = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

function toRow(s: InvoiceState): Row {
  const d = s.detail as D;
  const recipient = d.recipient as { name?: string; email?: string } | null;
  const receipt = d.receipt as D | undefined;
  const tickets = (d.tickets as D[] | undefined) ?? [];
  const stale = (d.stale_contacts as D[] | undefined) ?? [];
  return {
    group: s.grp,
    customer: str(d.customer_name),
    invoice: s.invoice_id,
    amount: Number(d.amount ?? 0),
    days_late: s.days_past_due,
    due: str(d.due_date),
    issued: str(d.issue_date),
    stage: s.stage === "grace" ? "Before first reminder" : s.stage ? `${s.stage.replace("-day", " day")} reminder`.replace("courtesy reminder", "Courtesy note") : null,
    reason: s.reason,
    owner: s.owner,
    next: s.route,
    type: str(d.invoice_type),
    ledger_status: str(d.invoice_status),
    pays_by: str(d.payment_method),
    plan: str(d.plan),
    arr: d.arr === null || d.arr === undefined ? null : Number(d.arr),
    top: s.top_account,
    escalation: s.escalation,
    am: str(d.account_manager),
    contact: recipient ? `${recipient.name ?? ""} <${recipient.email ?? ""}>` : null,
    stale_contacts: stale.length ? stale.map((c) => String(c.name)).join(", ") : null,
    receipt: receipt ? str(receipt.payment_id) : null,
    received: receipt ? str(receipt.received_date) : null,
    receipt_amount: receipt ? Number(receipt.amount) : null,
    payer: receipt ? str(receipt.payer_name) : null,
    memo: receipt ? str(receipt.memo) : null,
    match: d.match_confidence ? `${d.match_how}, ${String(d.match_confidence).replace("_", " ")}` : null,
    tickets: tickets.length ? tickets.map((t) => `${t.ticket_id} (${t.created}, ${t.status})`).join("; ") : null,
    review: str(d.review),
    email:
      (s.grp === "clear_to_chase" || s.grp === "needs_person") && isReminderStage(s.stage) ? `/reminders?invoice=${s.invoice_id}` : null,
    flags: Array.isArray(d.hold_flags) && d.hold_flags.length ? (d.hold_flags as string[]).join(", ") : null,
    writeoff_in: d.days_to_writeoff === undefined ? null : Number(d.days_to_writeoff),
  };
}

const C = {
  group: { key: "group", label: "Group", type: "group", filter: true },
  customer: { key: "customer", label: "Customer" },
  invoice: { key: "invoice", label: "Invoice" },
  amount: { key: "amount", label: "Amount", type: "money", total: true },
  days_late: { key: "days_late", label: "Days past due", type: "number" },
  due: { key: "due", label: "Due", type: "date" },
  issued: { key: "issued", label: "Issued", type: "date" },
  stage: { key: "stage", label: "Stage", filter: true },
  reason: { key: "reason", label: "Why it is here", type: "long" },
  owner: { key: "owner", label: "Owner", filter: true },
  next: { key: "next", label: "Next step", type: "long" },
  type: { key: "type", label: "Type" },
  ledger_status: { key: "ledger_status", label: "Ledger status" },
  pays_by: { key: "pays_by", label: "Pays by", filter: true },
  plan: { key: "plan", label: "Plan", filter: true },
  arr: { key: "arr", label: "ARR", type: "money" },
  top: { key: "top", label: "Top account", type: "bool" },
  escalation: { key: "escalation", label: "Escalation", type: "bool" },
  am: { key: "am", label: "Account manager", filter: true },
  contact: { key: "contact", label: "Billing contact" },
  stale_contacts: { key: "stale_contacts", label: "Contacts who left" },
  receipt: { key: "receipt", label: "Receipt" },
  received: { key: "received", label: "Received", type: "date" },
  receipt_amount: { key: "receipt_amount", label: "Receipt amount", type: "money" },
  payer: { key: "payer", label: "Payer on bank line" },
  memo: { key: "memo", label: "Memo" },
  match: { key: "match", label: "Match" },
  tickets: { key: "tickets", label: "Tickets" },
  flags: { key: "flags", label: "Escalation type" },
  review: { key: "review", label: "Reader check", filter: true },
  email: { key: "email", label: "Reminder", type: "link", linkLabel: "Email" },
  writeoff_in: { key: "writeoff_in", label: "Days to write-off", type: "number" },
} satisfies Record<string, Column>;

const LEAD = [C.customer, C.invoice, C.amount, C.days_late];
const TAIL = [C.owner, C.next, C.due, C.issued, C.type, C.pays_by, C.plan, C.arr, C.top, C.am, C.contact, C.stale_contacts];

const COLUMNS: Record<Group | "all", Column[]> = {
  all: [C.group, ...LEAD, C.stage, C.reason, ...TAIL, C.escalation],
  disputed: [...LEAD, C.reason, C.tickets, C.review, ...TAIL, C.escalation],
  on_hold: [...LEAD, C.flags, C.reason, C.tickets, C.review, ...TAIL],
  cash_to_apply: [...LEAD, C.receipt, C.received, C.receipt_amount, C.payer, C.memo, C.match, C.reason, ...TAIL],
  clear_to_chase: [...LEAD, C.stage, C.email, C.reason, ...TAIL],
  needs_person: [...LEAD, C.stage, C.email, C.reason, ...TAIL],
  failed_card: [...LEAD, C.writeoff_in, C.reason, ...TAIL],
  not_due: [C.customer, C.invoice, C.amount, C.due, C.reason, C.issued, C.type, C.pays_by, C.plan, C.arr, C.top, C.am, C.contact],
};

export default async function GroupPage(props: { params: Promise<{ key: string }> }) {
  const { key } = await props.params;
  if (key !== "all" && !isGroup(key)) notFound();
  const run = await getLatestRun();
  const states = run ? await getStates() : [];
  const rows = states.filter((s) => key === "all" || s.grp === key).map(toRow);
  const total = rows.reduce((a, r) => a + Number(r.amount), 0);
  const overdue = states.filter((s) => (key === "all" || s.grp === key) && s.is_overdue);
  const overdueAmount = overdue.reduce((a, s) => a + Number((s.detail as D).amount ?? 0), 0);
  const title = key === "all" ? "All open invoices" : GROUP_STYLE[key].label;
  const about = key === "all" ? "Every open invoice with the group the tool put it in." : GROUP_STYLE[key].about;

  return (
    <Shell run={run} current={key}>
      <h1 className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
        {key !== "all" && <span aria-hidden className={`inline-block h-3 w-3 rounded-sm ${GROUP_STYLE[key].bg}`} />}
        {title}
      </h1>
      <p className="mt-1 max-w-3xl text-[13px] text-muted">{about}</p>
      <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-[13px]">
        <Stat term="Invoices" value={String(rows.length)} />
        <Stat term="Amount" value={usd(total)} />
        <Stat term="Overdue" value={`${usd(overdueAmount)} (${overdue.length})`} />
        {run && key !== "all" && key !== "not_due" && (
          <Stat term="Share of all overdue" value={pct(overdueAmount, run.summary.overdueAmount)} />
        )}
      </dl>
      <div className="mt-4">
        <DataTable
          columns={COLUMNS[key]}
          rows={rows}
          defaultSort={key === "not_due" ? { key: "due", dir: "asc" } : { key: "amount", dir: "desc" }}
          exportName={`invoices-${key}`}
          empty="No invoices in this group on this run."
        />
      </div>
    </Shell>
  );
}

function Stat({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{term}</dt>
      <dd className="text-[15px] font-semibold">{value}</dd>
    </div>
  );
}
