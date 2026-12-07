import { db } from "@/lib/db";
import { UploadPanel } from "@/components/UploadPanel";
import { FILE_KINDS } from "@/lib/upload";
import Link from "next/link";
import { DataTable, type Column, type Row } from "@/components/DataTable";
import { Shell } from "@/components/Shell";
import { topAccounts } from "@/lib/engine/sort";
import {
  getLatestRun,
  getOpenInvoices,
  getStates,
  getTable,
  getTicketsForCustomers,
  getUnappliedPayments,
} from "@/lib/read";
import type { Customer, InvoiceState } from "@/lib/types";

export const dynamic = "force-dynamic";

type Raw = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

const TABS = [
  { key: "invoices", label: "Invoices" },
  { key: "receipts", label: "Receipts" },
  { key: "tickets", label: "Tickets" },
  { key: "customers", label: "Customers" },
  { key: "contacts", label: "Contacts" },
  { key: "contracts", label: "Contracts" },
] as const;
type Tab = (typeof TABS)[number]["key"];

async function build(tab: Tab, all: boolean, states: InvoiceState[]): Promise<{ columns: Column[]; rows: Row[]; note: string; sort?: { key: string; dir: "asc" | "desc" }; toggle?: boolean }> {
  const stateById = new Map(states.map((x) => [x.invoice_id, x]));

  if (tab === "invoices") {
    const raw = all ? await getTable("invoices", "invoice_id") : await getOpenInvoices();
    return {
      toggle: true,
      note: all
        ? "Every invoice in the ledger. Labels exist only for invoices that are still open."
        : "Open invoices from the ledger, with the label the tool gave each one.",
      sort: { key: "amount", dir: "desc" },
      columns: [
        { key: "invoice_id", label: "Invoice" },
        { key: "customer_name", label: "Customer" },
        { key: "customer_id", label: "Customer ID" },
        { key: "type", label: "Type", filter: true },
        { key: "issue_date", label: "Issued", type: "date" },
        { key: "due_date", label: "Due", type: "date" },
        { key: "amount", label: "Amount", type: "money", total: true },
        { key: "status", label: "Ledger status", filter: true },
        { key: "paid_date", label: "Paid", type: "date" },
        { key: "payment_method", label: "Pays by", filter: true },
        { key: "label_group", label: "Label: group", type: "group", filter: true },
        { key: "label_stage", label: "Label: stage", filter: true },
        { key: "label_days", label: "Label: days past due", type: "number" },
        { key: "label_top", label: "Label: top account", type: "bool" },
        { key: "label_owner", label: "Label: owner", filter: true },
        { key: "label_reason", label: "Label: reason", type: "long" },
      ],
      rows: raw.map((r) => {
        const st = stateById.get(String(r.invoice_id));
        return {
          invoice_id: s(r.invoice_id),
          customer_name: s(r.customer_name),
          customer_id: s(r.customer_id),
          type: s(r.type),
          issue_date: s(r.issue_date),
          due_date: s(r.due_date),
          amount: n(r.amount),
          status: s(r.status),
          paid_date: s(r.paid_date),
          payment_method: s(r.payment_method),
          label_group: st?.grp ?? null,
          label_stage: st?.stage ?? null,
          label_days: st ? st.days_past_due : null,
          label_top: st ? st.top_account : null,
          label_owner: st?.owner ?? null,
          label_reason: st?.reason ?? null,
        };
      }),
    };
  }

  if (tab === "receipts") {
    const raw = all ? await getTable("payments", "payment_id") : await getUnappliedPayments();
    const matches = await getTable("payment_matches", "payment_id");
    const matchById = new Map(matches.map((m) => [String(m.payment_id), m]));
    return {
      toggle: true,
      note: all
        ? "Every bank and Stripe receipt. Labels exist only for receipts not yet applied to an invoice."
        : "Receipts that have arrived but are not applied in the ledger, with the match the tool found.",
      sort: { key: "received_date", dir: "desc" },
      columns: [
        { key: "payment_id", label: "Receipt" },
        { key: "received_date", label: "Received", type: "date" },
        { key: "amount", label: "Amount", type: "money", total: true },
        { key: "method", label: "Method", filter: true },
        { key: "payer_name", label: "Payer on bank line" },
        { key: "memo", label: "Memo" },
        { key: "applied_date", label: "Applied", type: "date" },
        { key: "invoice_id", label: "Applied to" },
        { key: "label_how", label: "Label: matched by", filter: true },
        { key: "label_conf", label: "Label: confidence", filter: true },
        { key: "label_proposed", label: "Label: proposed invoice" },
        { key: "label_held", label: "Label: invoices held" },
      ],
      rows: raw.map((r) => {
        const m = matchById.get(String(r.payment_id));
        const cands = (m?.candidates as string[] | undefined) ?? [];
        return {
          payment_id: s(r.payment_id),
          received_date: s(r.received_date),
          amount: n(r.amount),
          method: s(r.method),
          payer_name: s(r.payer_name),
          memo: s(r.memo),
          applied_date: s(r.applied_date),
          invoice_id: s(r.invoice_id),
          label_how: m ? s(m.how) : null,
          label_conf: m ? String(m.confidence).replace("_", " ") : null,
          label_proposed: m ? s(m.proposed_invoice_id) : null,
          label_held: cands.length ? cands.join(", ") : null,
        };
      }),
    };
  }

  if (tab === "tickets") {
    const custIds = [...new Set(states.map((x) => x.customer_id))];
    const raw = all ? await getTable("tickets", "ticket_id") : await getTicketsForCustomers(custIds);
    const reads = await getTable("ticket_reads", "ticket_id");
    const readById = new Map(reads.map((r) => [String(r.ticket_id), r]));
    return {
      toggle: true,
      note: all
        ? "Every support ticket since July 2026. Labels exist only for tickets the tool flagged."
        : "Tickets from customers with an open invoice. These are the ones the tool reads.",
      sort: { key: "created_at", dir: "desc" },
      columns: [
        { key: "ticket_id", label: "Ticket" },
        { key: "created_at", label: "Created" },
        { key: "customer_name", label: "Customer" },
        { key: "subject", label: "Subject" },
        { key: "body", label: "Body", type: "long" },
        { key: "category", label: "Zendesk category", filter: true },
        { key: "priority", label: "Priority", filter: true },
        { key: "assignee", label: "Assignee", filter: true },
        { key: "status", label: "Status", filter: true },
        { key: "label_source", label: "Label: read by", filter: true },
        { key: "label_dispute", label: "Label: disputes their bill", type: "bool" },
        { key: "label_withholding", label: "Label: withholding payment", type: "bool" },
        { key: "label_invoice", label: "Label: invoice" },
        { key: "label_claim", label: "Label: claim type", filter: true },
        { key: "label_summary", label: "Label: claim in one line", type: "long" },
        { key: "label_complaint", label: "Label: complaint", type: "bool" },
        { key: "label_flags", label: "Label: escalation", filter: true },
        { key: "label_quote", label: "Label: sentence that triggered it", type: "long" },
      ],
      rows: raw.map((r) => {
        const rd = readById.get(String(r.ticket_id));
        const flags = (rd?.hold_flags as string[] | undefined) ?? [];
        return {
          ticket_id: s(r.ticket_id),
          created_at: s(r.created_at)?.replace("T", " ").slice(0, 16) ?? null,
          customer_name: s(r.customer_name),
          subject: s(r.subject),
          body: s(r.body),
          category: s(r.category),
          priority: s(r.priority),
          assignee: s(r.assignee),
          status: s(r.status),
          label_source: rd ? (rd.source === "ai" ? "AI" : "keyword rule") : null,
          label_dispute: rd ? Boolean(rd.is_dispute) : null,
          label_withholding: rd ? Boolean(rd.withholding) : null,
          label_invoice: rd ? s(rd.invoice_ref) : null,
          label_claim: rd && rd.claim_type ? String(rd.claim_type).replace(/_/g, " ") : null,
          label_summary: rd ? s(rd.claim_summary) : null,
          label_complaint: rd ? Boolean(rd.is_complaint) : null,
          label_flags: flags.length ? flags.join(", ") : null,
          label_quote: rd ? s(rd.trigger_sentence) : null,
        };
      }),
    };
  }

  if (tab === "customers") {
    const raw = await getTable("customers", "customer_id");
    const top = topAccounts(raw.map((r) => ({ ...r, current_arr: n(r.current_arr) })) as unknown as Customer[], 50);
    const byCust = new Map<string, InvoiceState[]>();
    for (const st of states) byCust.set(st.customer_id, [...(byCust.get(st.customer_id) ?? []), st]);
    return {
      note: "Every customer, active and churned, with what the tool knows about their open invoices.",
      sort: { key: "current_arr", dir: "desc" },
      columns: [
        { key: "customer_id", label: "Customer ID" },
        { key: "name", label: "Customer" },
        { key: "plan", label: "Plan", filter: true },
        { key: "status", label: "Status", filter: true },
        { key: "current_arr", label: "ARR", type: "money", total: true },
        { key: "current_seats", label: "Seats", type: "number" },
        { key: "payment_method", label: "Pays by", filter: true },
        { key: "billing_frequency", label: "Billed", filter: true },
        { key: "renewal_date", label: "Renews", type: "date" },
        { key: "account_manager", label: "Account manager", filter: true },
        { key: "label_top", label: "Label: top account", type: "bool" },
        { key: "label_open", label: "Label: open invoices", type: "number" },
        { key: "label_overdue", label: "Label: overdue", type: "money", total: true },
        { key: "label_groups", label: "Label: groups" },
      ],
      rows: raw.map((r) => {
        const mine = byCust.get(String(r.customer_id)) ?? [];
        return {
          customer_id: s(r.customer_id),
          name: s(r.name),
          plan: s(r.plan),
          status: s(r.status),
          current_arr: n(r.current_arr),
          current_seats: n(r.current_seats),
          payment_method: s(r.payment_method),
          billing_frequency: s(r.billing_frequency),
          renewal_date: s(r.renewal_date),
          account_manager: s(r.account_manager),
          label_top: top.ids.has(String(r.customer_id)),
          label_open: mine.length || null,
          label_overdue: mine.filter((m) => m.is_overdue).reduce((a, m) => a + Number((m.detail as Raw).amount ?? 0), 0) || null,
          label_groups: mine.length ? [...new Set(mine.map((m) => m.grp.replace(/_/g, " ")))].join(", ") : null,
        };
      }),
    };
  }

  if (tab === "contacts") {
    const raw = await getTable("contacts", "contact_id");
    const used = new Set(states.map((st) => String(((st.detail as Raw).recipient as Raw | null)?.email ?? "")));
    return {
      note: "Named contacts at each customer. The tool only writes to active billing contacts.",
      sort: { key: "contact_id", dir: "asc" },
      columns: [
        { key: "contact_id", label: "Contact" },
        { key: "customer_id", label: "Customer ID" },
        { key: "first_name", label: "First name" },
        { key: "last_name", label: "Last name" },
        { key: "email", label: "Email" },
        { key: "role", label: "Role", filter: true },
        { key: "status", label: "Status", filter: true },
        { key: "label_recipient", label: "Label: reminder recipient", type: "bool" },
      ],
      rows: raw.map((r) => ({
        contact_id: s(r.contact_id),
        customer_id: s(r.customer_id),
        first_name: s(r.first_name),
        last_name: s(r.last_name),
        email: s(r.email),
        role: s(r.role),
        status: s(r.status),
        label_recipient: used.has(String(r.email ?? "")),
      })),
    };
  }

  const raw = await getTable("contracts", "id");
  return {
    note: "One row per annual contract term. Disputed invoices are checked against these.",
    sort: { key: "term_start", dir: "desc" },
    columns: [
      { key: "customer_id", label: "Customer ID" },
      { key: "term_start", label: "Term start", type: "date" },
      { key: "term_end", label: "Term end", type: "date" },
      { key: "plan", label: "Plan", filter: true },
      { key: "seats", label: "Seats", type: "number" },
      { key: "price", label: "Price per seat per month", type: "money" },
      { key: "platform_fee", label: "Platform fee", type: "money" },
      { key: "arr", label: "ARR", type: "money" },
      { key: "change_type", label: "Change", filter: true },
      { key: "prior_arr", label: "Prior ARR", type: "money" },
    ],
    rows: raw.map((r) => ({
      customer_id: s(r.customer_id),
      term_start: s(r.term_start),
      term_end: s(r.term_end),
      plan: s(r.plan),
      seats: n(r.seats),
      price: n(r.price_per_seat_per_month),
      platform_fee: n(r.platform_fee),
      arr: n(r.arr),
      change_type: s(r.change_type),
      prior_arr: n(r.prior_arr),
    })),
  };
}

export default async function SourcePage(props: { searchParams: Promise<{ t?: string; all?: string }> }) {
  const sp = await props.searchParams;
  const tab = (TABS.find((t) => t.key === sp.t)?.key ?? "invoices") as Tab;
  const all = sp.all === "1";
  const run = await getLatestRun();
  const states = run ? await getStates() : [];
  const view = await build(tab, all, states);
  const { data: uploads } = await db().from("events").select("at,detail").eq("action", "file_uploaded").order("id", { ascending: false }).limit(3);
  const { count: historyRows } = await db().from("reminders").select("invoice_id", { count: "exact", head: true }).eq("delivery", "before_tool");
  const recent = (uploads ?? []).map((u) => {
    const d = u.detail as { file?: string; added?: number; updated?: number };
    return {
      when: new Date(u.at as string).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
      text: `${d.file ?? "file"}, ${d.added ?? 0} new and ${d.updated ?? 0} updated`,
    };
  });

  return (
    <Shell run={run} current="source">
      <h1 className="text-xl font-semibold tracking-tight">Source data</h1>
      <p className="mt-1 text-[13px] text-muted">
        The records the tool works from, as loaded from the data room. Columns starting with &ldquo;Label&rdquo; are
        added by the tool.
      </p>
      <div className="mt-4">
        <UploadPanel kinds={FILE_KINDS.map((k) => ({ label: k.label, needs: k.needs.join(", "), also: k.also }))} recent={recent} historyRows={historyRows ?? 0} />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-1 border-b border-rule">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/source?t=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === t.key ? "border-ink font-semibold" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <p className="text-muted">{view.note}</p>
        {view.toggle && (
          <Link href={`/source?t=${tab}${all ? "" : "&all=1"}`} className="font-medium text-accent hover:underline">
            {all ? "Show only what the tool reads" : "Show every record"}
          </Link>
        )}
      </div>
      <div className="mt-3">
        <DataTable key={`${tab}-${all}`} columns={view.columns} rows={view.rows} defaultSort={view.sort} exportName={`source-${tab}`} />
      </div>
    </Shell>
  );
}
