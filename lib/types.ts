export type Customer = {
  customer_id: string;
  name: string;
  plan: string | null;
  status: string | null;
  payment_method: string | null;
  billing_frequency: string | null;
  current_seats: number | null;
  current_arr: number | null;
  renewal_date: string | null;
  account_manager: string | null;
};

export type Contact = {
  contact_id: string;
  customer_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  role: string | null;
  status: string | null;
};

export type Invoice = {
  invoice_id: string;
  customer_id: string;
  customer_name: string | null;
  type: string | null;
  issue_date: string;
  due_date: string;
  amount: number;
  status: string;
  paid_date: string | null;
  payment_method: string | null;
};

export type Payment = {
  payment_id: string;
  received_date: string;
  amount: number;
  method: string | null;
  payer_name: string | null;
  memo: string | null;
  applied_date: string | null;
  invoice_id: string | null;
};

export type Ticket = {
  ticket_id: string;
  created_at: string;
  customer_id: string | null;
  subject: string | null;
  body: string | null;
  category: string | null;
  priority: string | null;
  assignee: string | null;
  status: string | null;
};

export type TicketRead = {
  ticket_id: string;
  is_dispute: boolean;
  withholding: boolean;
  invoice_ref: string | null;
  claim_type: string | null;
  claim_summary: string | null;
  is_complaint: boolean;
  hold_flags: string[];
  trigger_sentence: string | null;
  source: "rule" | "ai";
  model?: string | null;
  /** The AI Reader reads every ticket twice. False when the two reads reached different verdicts. */
  agrees?: boolean | null;
  /** What each of the two reads concluded, in a few words. */
  second?: { first: string; second: string } | null;
};

export type Group =
  | "cash_to_apply"
  | "disputed"
  | "on_hold"
  | "failed_card"
  | "needs_person"
  | "clear_to_chase"
  | "not_due";

export type Stage = "courtesy" | "grace" | "7-day" | "21-day" | "45-day" | null;

export type InvoiceState = {
  invoice_id: string;
  customer_id: string;
  grp: Group;
  reason: string;
  rule_id: string;
  stage: Stage;
  days_past_due: number;
  is_overdue: boolean;
  top_account: boolean;
  escalation: boolean;
  owner: string;
  route: string;
  detail: Record<string, unknown>;
};

export type MatchConfidence = "confident" | "ambiguous" | "customer_only" | "none";

export type PaymentMatch = {
  payment_id: string;
  how: "memo" | "name+amount" | "name only" | "amount only" | "none";
  confidence: MatchConfidence;
  candidates: string[];
  proposed_invoice_id: string | null;
  customer_ids: string[];
};

export type Settings = {
  as_of: string;
  stage_days: { courtesy: number; first: number; second: number; final: number };
  top_account_count: number;
  escalate_after_days: number;
  credit_approval_limit: number;
  auto_send_stages: string[];
  writeoff_days: number;
  writeoff_warning_days: number;
  paid_hold_days: { wire: number; ach: number; check: number };
  dispute_clock_days: number;
  hold_lookback_days: number;
  review_threshold: number;
  sender_name: string;
  payment_link_base: string;
  daily_run: "every_day" | "weekdays" | "off";
  email_mode: "test" | "live";
  auto_send_wait_hours: number;
  min_days_between_reminders: number;
  auto_min_reviewed_sends: number;
  auto_min_working_days: number;
  auto_max_edit_rate_pct: number;
  reply_minutes_assumed: number;
  person_only_alert_per_week: number;
  /** The date up to which reminders sent outside the tool are on record. Empty: nothing loaded yet. */
  reminder_history_through: string;
  /** The failed-card notice is the tool's own draft wording, not a Ledgerline template. Nothing goes out until the VP Finance approves it. */
  card_notice_approved: "yes" | "no";
  /** The VP Finance's own wording for the failed-card notices. Empty: the tool's draft is used. */
  card_wording: Partial<Record<"card" | "card-last", { subject: string; body: string }>>;
  card_notice_after_days: number;
  /** Where the weekly note for the COO goes. Empty: not set. */
  weekly_note_to: string;
};
