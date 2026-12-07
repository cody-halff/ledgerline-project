import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";

const DATA_DIR = path.join(process.cwd(), "data");

export function readCsv(name: string): Record<string, string>[] {
  const text = fs.readFileSync(path.join(DATA_DIR, name), "utf8");
  return parse(text, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
}

const blank = (v: string | undefined) => (v === undefined || v === "" ? null : v);
const num = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));

export function loadCustomers() {
  return readCsv("customers.csv").map((r) => ({
    customer_id: r.customer_id,
    name: r.name,
    website: blank(r.website),
    industry: blank(r.industry),
    country: blank(r.country),
    employees: num(r.employees),
    plan: blank(r.plan),
    status: blank(r.status),
    signup_date: blank(r.signup_date),
    churn_date: blank(r.churn_date),
    churn_reason: blank(r.churn_reason),
    billing_frequency: blank(r.billing_frequency),
    payment_method: blank(r.payment_method),
    current_seats: num(r.current_seats),
    current_arr: num(r.current_arr),
    renewal_date: blank(r.renewal_date),
    account_manager: blank(r.account_manager),
    acquisition_channel: blank(r.acquisition_channel),
    accounting_integration: blank(r.accounting_integration),
  }));
}

export function loadContacts() {
  return readCsv("contacts.csv").map((r) => ({
    contact_id: r.contact_id,
    customer_id: r.customer_id,
    first_name: blank(r.first_name),
    last_name: blank(r.last_name),
    email: blank(r.email),
    role: blank(r.role),
    status: blank(r.status),
  }));
}

export function loadContracts() {
  return readCsv("contracts.csv").map((r) => ({
    customer_id: r.customer_id,
    term_start: blank(r.term_start),
    term_end: blank(r.term_end),
    plan: blank(r.plan),
    seats: num(r.seats),
    price_per_seat_per_month: num(r.price_per_seat_per_month),
    platform_fee: num(r.platform_fee),
    arr: num(r.arr),
    change_type: blank(r.change_type),
    prior_arr: num(r.prior_arr),
  }));
}

export function loadInvoices() {
  return readCsv("invoices.csv").map((r) => ({
    invoice_id: r.invoice_id,
    customer_id: r.customer_id,
    customer_name: blank(r.customer_name),
    type: blank(r.type),
    issue_date: r.issue_date,
    due_date: r.due_date,
    service_period_months: num(r.service_period_months),
    amount: Number(r.amount),
    currency: blank(r.currency),
    status: r.status,
    paid_date: blank(r.paid_date),
    payment_method: blank(r.payment_method),
  }));
}

export function loadPayments() {
  return readCsv("payments.csv").map((r) => ({
    payment_id: r.payment_id,
    received_date: r.received_date,
    amount: Number(r.amount),
    method: blank(r.method),
    payer_name: blank(r.payer_name),
    memo: blank(r.memo),
    applied_date: blank(r.applied_date),
    invoice_id: blank(r.invoice_id),
  }));
}

export function loadTickets() {
  return readCsv("tickets.csv").map((r) => ({
    ticket_id: r.ticket_id,
    created_at: r.created_at,
    customer_id: blank(r.customer_id),
    customer_name: blank(r.customer_name),
    requester_name: blank(r.requester_name),
    requester_email: blank(r.requester_email),
    channel: blank(r.channel),
    subject: blank(r.subject),
    body: blank(r.body),
    category: blank(r.category),
    priority: blank(r.priority),
    assignee: blank(r.assignee),
    first_response_at: blank(r.first_response_at),
    status: blank(r.status),
    resolved_at: blank(r.resolved_at),
    csat_rating: num(r.csat_rating),
  }));
}
