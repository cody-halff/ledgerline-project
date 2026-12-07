import { parse } from "csv-parse/sync";
import { toContact, toCustomer, toInvoice, toPayment, toTicket } from "./data-files";
import { db } from "./db";

type Raw = Record<string, string>;

/** The kinds of file the tool takes, and the columns that identify each. Layouts follow the data room exports. */
export const FILE_KINDS = [
  { kind: "payments", label: "Bank receipts", needs: ["payment_id", "received_date", "amount"], also: "method, payer_name, memo, applied_date, invoice_id" },
  { kind: "invoices", label: "Invoice ledger", needs: ["invoice_id", "customer_id", "issue_date", "due_date", "amount", "status"], also: "customer_name, type, service_period_months, paid_date, payment_method" },
  { kind: "tickets", label: "Support tickets", needs: ["ticket_id", "created_at", "customer_id"], also: "subject, body, requester_name, status, first_response_at, resolved_at" },
  { kind: "customers", label: "Customers", needs: ["customer_id", "name", "plan"], also: "current_arr, account_manager, payment_method, billing_frequency" },
  { kind: "contacts", label: "Contacts", needs: ["contact_id", "customer_id", "email"], also: "first_name, last_name, role, status" },
  {
    kind: "reminder_history",
    label: "Reminders already sent",
    needs: ["date", "invoice or to or subject"],
    also: "stage, customer. The AR tracker or an export of the ar@ sent folder. A row with no invoice number is matched on the recipient and holds all that customer's invoices inside the gap",
  },
] as const;

export type FileKind = (typeof FILE_KINDS)[number]["kind"];

const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** Works out which kind of file this is from its header row. The most specific match wins. */
export function detectKind(headers: string[]): FileKind | null {
  const have = new Set(headers.map(norm));
  if (have.has("payment_id") && have.has("received_date")) return "payments";
  if (have.has("ticket_id") && have.has("created_at")) return "tickets";
  if (have.has("contact_id")) return "contacts";
  if (have.has("invoice_id") && have.has("issue_date") && have.has("due_date")) return "invoices";
  const hasDate = [...have].some((h) => h === "date" || h === "sent" || h === "sent_date" || h === "date_sent");
  const hasWho = ["invoice", "invoice_id", "invoice_number", "to", "recipient", "subject"].some((h) => have.has(h));
  if (hasDate && hasWho && !have.has("issue_date") && !have.has("amount")) return "reminder_history";
  if (have.has("customer_id") && have.has("name")) return "customers";
  return null;
}

const STAGE_WORDS: [RegExp, string][] = [
  [/courtesy|heads|before|pre/i, "courtesy"],
  [/final|45|third|3rd/i, "45-day"],
  [/second|2nd|21/i, "21-day"],
  [/first|1st|7/i, "7-day"],
];
const isoDate = (v: string): string | null => {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  const parsed = Date.parse(t);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10);
};

async function existingIds(table: string, key: string, ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await db().from(table).select(key).in(key, ids.slice(i, i + 300));
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as unknown as Record<string, string>[]) found.add(r[key]);
  }
  return found;
}

/**
 * Keeps only the columns the file actually has (plus the id). A partial export, such as the AR aging
 * report, then updates what it carries and leaves every other field as it was, instead of blanking it.
 */
function onlyPresent<T extends Record<string, unknown>>(rows: T[], present: Set<string>, always: string[]): Record<string, unknown>[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => present.has(k) || always.includes(k))));
}

async function upsert(table: string, key: string, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db().from(table).upsert(rows.slice(i, i + 500), { onConflict: key });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

/**
 * Loads one uploaded file. Rows are matched on their id: new ones are added, existing ones updated.
 * Decisions people have made in the tool are never overwritten by an older ledger export.
 */
export async function loadFile(text: string) {
  const records = parse(text, { columns: true, skip_empty_lines: true, bom: true, trim: true }) as Raw[];
  if (records.length === 0) throw new Error("The file has a header row but no rows under it.");
  const headers = Object.keys(records[0]);
  const kind = detectKind(headers);
  if (!kind) {
    throw new Error(`The columns (${headers.slice(0, 8).join(", ")}) do not match any file the tool takes. See the list under the upload box.`);
  }
  const spec = FILE_KINDS.find((k) => k.kind === kind)!;
  const rows = records.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [norm(k), v]))) as Raw[];
  const supa = db();
  const present = new Set(Object.keys(rows[0]));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let latest: string | null = null;
  const notes: string[] = [];

  if (kind === "payments") {
    const mapped = rows.filter((r) => r.payment_id && r.received_date).map(toPayment);
    skipped = rows.length - mapped.length;
    const have = await existingIds("payments", "payment_id", mapped.map((m) => m.payment_id));
    // A receipt someone has applied in the tool keeps that application until the ledger shows it too.
    const { data: applied } = await supa.from("payment_matches").select("payment_id,applied_invoice_id").eq("status", "applied");
    const appliedTo = new Map((applied ?? []).map((a) => [a.payment_id as string, a.applied_invoice_id as string]));
    let kept = 0;
    const safe = mapped.map((m) => {
      const mine = appliedTo.get(m.payment_id);
      if (mine && !m.invoice_id) {
        kept += 1;
        return { ...m, invoice_id: mine };
      }
      return m;
    });
    await upsert("payments", "payment_id", onlyPresent(safe, present, ["payment_id", ...(kept ? ["invoice_id"] : [])]));
    added = safe.filter((m) => !have.has(m.payment_id)).length;
    updated = safe.length - added;
    latest = safe.reduce<string | null>((a, m) => (!a || m.received_date > a ? m.received_date : a), null);
    if (kept) notes.push(`${kept} receipt${kept === 1 ? "" : "s"} applied in the tool kept that application.`);
  } else if (kind === "invoices") {
    const mapped = rows.filter((r) => r.invoice_id && r.due_date).map(toInvoice);
    skipped = rows.length - mapped.length;
    const have = await existingIds("invoices", "invoice_id", mapped.map((m) => m.invoice_id));
    const { data: applied } = await supa.from("payment_matches").select("applied_invoice_id").eq("status", "applied");
    const paidHere = new Set((applied ?? []).map((a) => a.applied_invoice_id as string));
    const { data: current } = paidHere.size ? await supa.from("invoices").select("invoice_id,status,paid_date").in("invoice_id", [...paidHere]) : { data: [] };
    const currentById = new Map((current ?? []).map((c) => [c.invoice_id as string, c]));
    let kept = 0;
    const safe = mapped.map((m) => {
      const cur = currentById.get(m.invoice_id);
      if (cur && cur.status === "paid" && m.status !== "paid") {
        kept += 1;
        return { ...m, status: "paid", paid_date: cur.paid_date as string };
      }
      return m;
    });
    await upsert("invoices", "invoice_id", onlyPresent(safe, present, ["invoice_id", ...(kept ? ["status", "paid_date"] : [])]));
    added = safe.filter((m) => !have.has(m.invoice_id)).length;
    updated = safe.length - added;
    latest = safe.reduce<string | null>((a, m) => (!a || m.issue_date > a ? m.issue_date : a), null);
    if (kept) notes.push(`${kept} invoice${kept === 1 ? "" : "s"} marked paid in the tool stayed paid.`);
  } else if (kind === "tickets") {
    const mapped = rows.filter((r) => r.ticket_id).map(toTicket);
    skipped = rows.length - mapped.length;
    const have = await existingIds("tickets", "ticket_id", mapped.map((m) => m.ticket_id));
    await upsert("tickets", "ticket_id", onlyPresent(mapped, present, ["ticket_id"]));
    added = mapped.filter((m) => !have.has(m.ticket_id)).length;
    updated = mapped.length - added;
    latest = mapped.reduce<string | null>((a, m) => (!a || String(m.created_at) > a ? String(m.created_at).slice(0, 10) : a), null);
    notes.push("New tickets are read by the AI Reader on this refresh.");
  } else if (kind === "customers") {
    const mapped = rows.filter((r) => r.customer_id).map(toCustomer);
    skipped = rows.length - mapped.length;
    const have = await existingIds("customers", "customer_id", mapped.map((m) => m.customer_id));
    await upsert("customers", "customer_id", onlyPresent(mapped, present, ["customer_id"]));
    added = mapped.filter((m) => !have.has(m.customer_id)).length;
    updated = mapped.length - added;
  } else if (kind === "contacts") {
    const mapped = rows.filter((r) => r.contact_id).map(toContact);
    skipped = rows.length - mapped.length;
    const have = await existingIds("contacts", "contact_id", mapped.map((m) => m.contact_id));
    await upsert("contacts", "contact_id", onlyPresent(mapped, present, ["contact_id"]));
    added = mapped.filter((m) => !have.has(m.contact_id)).length;
    updated = mapped.length - added;
  } else {
    // Reminders sent before the tool, from the AR tracker: invoice, date, stage.
    const dateKey = Object.keys(rows[0]).find((k) => k === "date" || k === "sent" || k === "sent_date" || k === "date_sent") ?? Object.keys(rows[0]).find((k) => k.includes("date")) ?? "date";
    const { data: mine, error } = await supa.from("reminders").select("invoice_id,stage,delivery");
    if (error) throw new Error(error.message);
    const byTool = new Set((mine ?? []).filter((r) => r.delivery !== "before_tool").map((r) => `${r.invoice_id}|${r.stage}`));
    // Rows without an invoice number are matched on the recipient's address or the customer's name,
    // and then count against every open invoice that customer has. That errs toward not chasing.
    const { data: contactRows } = await supa.from("contacts").select("customer_id,email");
    const customerByEmail = new Map((contactRows ?? []).filter((c) => c.email).map((c) => [String(c.email).toLowerCase(), String(c.customer_id)]));
    const { data: openRows } = await supa.from("invoices").select("invoice_id,customer_id,customer_name").in("status", ["open", "overdue", "payment_failed"]);
    const openByCustomer = new Map<string, string[]>();
    const customerByName = new Map<string, string>();
    for (const o of openRows ?? []) {
      openByCustomer.set(String(o.customer_id), [...(openByCustomer.get(String(o.customer_id)) ?? []), String(o.invoice_id)]);
      customerByName.set(String(o.customer_name ?? "").toLowerCase(), String(o.customer_id));
    }
    const seen = new Set<string>();
    const mapped: Record<string, unknown>[] = [];
    let byInvoice = 0;
    let byCustomer = 0;
    for (const r of rows) {
      const text = `${r.invoice_id ?? ""} ${r.invoice ?? ""} ${r.invoice_number ?? ""} ${r.subject ?? ""}`.toUpperCase();
      const invoice = text.match(/INV-\d+/)?.[0];
      const date = isoDate(r[dateKey] ?? "");
      const stage = STAGE_WORDS.find(([re]) => re.test(`${r.stage ?? ""} ${r.subject ?? ""}`))?.[1] ?? "unknown";
      const recipient = (r.to ?? r.recipient ?? r.email ?? "").toLowerCase().match(/[^\s<>,;]+@[^\s<>,;]+/)?.[0];
      const customerId = (recipient && customerByEmail.get(recipient)) || customerByName.get((r.customer ?? r.customer_name ?? "").toLowerCase());
      const targets = invoice ? [invoice] : customerId ? (openByCustomer.get(customerId) ?? []) : [];
      if (!date || targets.length === 0) {
        skipped += 1;
        continue;
      }
      if (invoice) byInvoice += 1;
      else byCustomer += 1;
      for (const target of targets) {
        const key = `${target}|${invoice ? stage : "unknown"}`;
        if (byTool.has(key) || seen.has(key)) continue;
        seen.add(key);
        mapped.push({
          invoice_id: target,
          stage: invoice ? stage : "unknown",
          status: "sent",
          subject: r.subject || "(sent before the tool)",
          body: "",
          edited: false,
          sent_by: "AR Specialist",
          delivery: "before_tool",
          automatic: false,
          sent_at: `${date}T12:00:00Z`,
        });
      }
      if (!latest || date > latest) latest = date;
    }
    notes.push(`Matched ${byInvoice} by invoice number and ${byCustomer} by customer only; ${skipped} could not be matched.`);
    if (mapped.length === 0) throw new Error("No row had a date and either an invoice number or a recipient the tool knows.");
    const had = new Set((mine ?? []).map((r) => `${r.invoice_id}|${r.stage}`));
    await upsert("reminders", "invoice_id,stage", mapped);
    added = mapped.filter((m) => !had.has(`${m.invoice_id}|${m.stage}`)).length;
    updated = mapped.length - added;
    if (latest) {
      const up = await supa.from("settings").upsert({ key: "reminder_history_through", value: latest, label: "Earlier reminders on record through", description: "Set when a reminder-history file is loaded." });
      if (up.error) throw new Error(up.error.message);
      notes.push(`Earlier reminders are now on record through ${latest}, so the history gate on automatic sending is lifted.`);
    }
  }

  await supa.from("events").insert({
    actor: "AR Specialist",
    action: "file_uploaded",
    detail: { file: spec.label, rows: rows.length, added, updated, skipped, latest_date: latest },
  });
  return { kind, label: spec.label, rows: rows.length, added, updated, skipped, latest, notes };
}
