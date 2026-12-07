-- Ledgerline collections desk: database schema.
-- Run this once in a new Supabase project (SQL editor), then use "Load the data room" in the app.

-- Source tables, loaded from the data room exports ------------------------------------------
create table public.customers (
  customer_id text primary key, name text not null, website text, industry text, country text,
  employees integer, plan text, status text, signup_date date, churn_date date, churn_reason text,
  billing_frequency text, payment_method text, current_seats integer, current_arr numeric,
  renewal_date date, account_manager text, acquisition_channel text, accounting_integration text
);
create table public.contacts (
  contact_id text primary key, customer_id text not null, first_name text, last_name text,
  email text, role text, status text
);
create index contacts_customer_idx on public.contacts (customer_id);
create table public.contracts (
  id bigint generated always as identity primary key, customer_id text not null, term_start date,
  term_end date, plan text, seats integer, price_per_seat_per_month numeric, platform_fee numeric,
  arr numeric, change_type text, prior_arr numeric
);
create index contracts_customer_idx on public.contracts (customer_id);
create table public.invoices (
  invoice_id text primary key, customer_id text not null, customer_name text, type text,
  issue_date date, due_date date, service_period_months integer, amount numeric, currency text,
  status text, paid_date date, payment_method text
);
create index invoices_customer_idx on public.invoices (customer_id);
create index invoices_status_idx on public.invoices (status);
create table public.payments (
  payment_id text primary key, received_date date, amount numeric, method text, payer_name text,
  memo text, applied_date date, invoice_id text
);
create index payments_invoice_idx on public.payments (invoice_id);
create table public.tickets (
  ticket_id text primary key, created_at timestamp, customer_id text, customer_name text,
  requester_name text, requester_email text, channel text, subject text, body text, category text,
  priority text, assignee text, first_response_at timestamp, status text, resolved_at timestamp,
  csat_rating numeric
);
create index tickets_customer_idx on public.tickets (customer_id);

-- Tool state ----------------------------------------------------------------------------------
create table public.settings (
  key text primary key, value jsonb not null, label text, description text,
  updated_at timestamptz not null default now()
);
create table public.runs (
  id bigint generated always as identity primary key, started_at timestamptz not null default now(),
  finished_at timestamptz, as_of date not null, feed_date date, summary jsonb
);
create table public.invoice_state (
  invoice_id text primary key, run_id bigint, customer_id text not null, grp text not null,
  reason text not null, rule_id text not null, stage text, days_past_due integer,
  is_overdue boolean not null default false, top_account boolean not null default false,
  escalation boolean not null default false, owner text, route text,
  detail jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now()
);
create index invoice_state_grp_idx on public.invoice_state (grp);
create table public.payment_matches (
  payment_id text primary key, run_id bigint, how text not null, confidence text not null,
  candidates jsonb not null default '[]'::jsonb, proposed_invoice_id text,
  -- proposed (the tool's match), applied, rejected (ruled out), or placed (a person said which customer paid)
  status text not null default 'proposed', decided_by text, decided_at timestamptz,
  applied_invoice_id text, prior_status text, note text, placed_customer_id text
);
create table public.ticket_reads (
  ticket_id text primary key, is_dispute boolean, withholding boolean, invoice_ref text,
  claim_type text, claim_summary text, is_complaint boolean, hold_flags text[],
  trigger_sentence text, source text not null default 'rule', model text,
  read_at timestamptz not null default now(),
  -- Every ticket is read twice by the AI. agrees is false when the two verdicts differed;
  -- second holds both verdicts in words: {first, second}.
  agrees boolean, second jsonb
);
-- A person's check of one AI read. "rejected" releases the hold and becomes an example for the reader.
create table public.read_reviews (
  ticket_id text primary key,
  verdict text not null check (verdict in ('confirmed','rejected')),
  note text, reviewer text not null default 'AR Specialist',
  reviewed_at timestamptz not null default now(),
  read_snapshot jsonb not null default '{}'::jsonb
);
alter table public.read_reviews enable row level security;
create table public.events (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  run_id bigint, invoice_id text, customer_id text, actor text not null default 'tool',
  action text not null, detail jsonb not null default '{}'::jsonb
);
create index events_invoice_idx on public.events (invoice_id);

-- One row per reminder a person or the tool has dealt with: sent, or deliberately not sent.
create table public.reminders (
  invoice_id text not null, stage text not null, status text not null,
  to_name text, to_email text, subject text not null, body text not null,
  edited boolean not null default false, tone jsonb,
  sent_by text not null default 'AR Specialist', sent_at timestamptz not null default now(),
  -- own_mail, tool, tool_test (redirected to the test inbox) or before_tool (loaded history)
  delivery text not null default 'own_mail', provider_id text, delivered_to text,
  automatic boolean not null default false, skip_reason text,
  primary key (invoice_id, stage)
);
-- When each due reminder first appeared, so an automatic one waits a day before it sends.
create table public.reminder_queue (
  invoice_id text not null, stage text not null, first_seen_at timestamptz not null default now(),
  primary key (invoice_id, stage)
);
-- One row per disputed invoice: the brief, then the decision and each sign-off.
create table public.disputes (
  invoice_id text primary key, ticket_ids text[] not null default '{}',
  brief jsonb not null default '{}'::jsonb, brief_reader text,
  status text not null default 'to_decide', decision text, credit numeric, corrected_amount numeric,
  decision_note text, decided_by text, decided_at timestamptz, approved_by text, approved_at timestamptz,
  closed_at timestamptz, sent_to_owner_at timestamptz, created_at timestamptz not null default now()
);
-- A person's spot check of a ticket the AI Reader passed. "missed" adds a hold.
create table public.pass_checks (
  ticket_id text primary key, verdict text not null, note text,
  checked_by text not null default 'AR Specialist', checked_at timestamptz not null default now()
);
-- Minutes a day spent on replies and on chasing colleagues, entered by the AR Specialist.
create table public.time_log (
  day date primary key, replies_minutes integer not null default 0, chasing_minutes integer not null default 0,
  note text, logged_at timestamptz not null default now()
);

-- Row level security on, with no policies: only the server key can read or write.
do $$
declare t text;
begin
  foreach t in array array['customers','contacts','contracts','invoices','payments','tickets',
                           'settings','runs','invoice_state','payment_matches','ticket_reads','events',
                           'reminders','reminder_queue','disputes','pass_checks','time_log']
  loop execute format('alter table public.%I enable row level security', t); end loop;
end $$;

-- Clears everything before a reload.
create or replace function public.reset_all() returns void
language sql security definer set search_path = public as $$
  truncate table customers, contacts, contracts, invoices, payments, tickets,
    runs, invoice_state, payment_matches, ticket_reads, events, settings restart identity;
$$;
revoke all on function public.reset_all() from public, anon, authenticated;
grant execute on function public.reset_all() to service_role;
