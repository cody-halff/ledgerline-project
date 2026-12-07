import type { Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  as_of: "2026-10-31",
  stage_days: { courtesy: -5, first: 7, second: 21, final: 45 },
  top_account_count: 50,
  escalate_after_days: 90,
  credit_approval_limit: 1000,
  // Start with nothing sending unreviewed. Turn on courtesy and 7-day once the AR Specialist rarely edits drafts.
  auto_send_stages: [],
  writeoff_days: 150,
  writeoff_warning_days: 14,
  paid_hold_days: { wire: 5, ach: 5, check: 10 },
  dispute_clock_days: 3,
  hold_lookback_days: 90,
  // A person checks every AI read that holds this much or more. Lower it to check more, raise it as trust builds.
  review_threshold: 5000,
  sender_name: "Priya",
  // Made up: the data room has no payment links. Replace with the real hosted-invoice address.
  payment_link_base: "https://pay.ledgerline.example/",
  // The timer fires once a day at 11:00 UTC (5am Central in winter). This says on which days it does the work.
  daily_run: "every_day",
  // Test: every message is redirected to the test inbox. Live: messages go to the contact on the invoice.
  email_mode: "test",
  // An automatic reminder waits this long in the queue before the daily run sends it, so a person can pull it.
  auto_send_wait_hours: 20,
  // Whatever the stage, an invoice is not chased again within this many days of its last reminder.
  min_days_between_reminders: 7,
  // What a stage must show under full review before it may send on its own.
  auto_min_reviewed_sends: 30,
  auto_min_working_days: 10,
  auto_max_edit_rate_pct: 5,
  // The plan's assumption for time on replies and chasing, to compare against what is logged.
  reply_minutes_assumed: 25,
  // Second reminders, final notices and top accounts stay with a person. Warn if that load grows to this many a week.
  person_only_alert_per_week: 10,
  // Until this is set, the tool does not know what was sent before it, so nothing sends on its own.
  reminder_history_through: "",
  // The failed-card wording is a draft written for this tool. A person at Ledgerline has to approve it first.
  card_notice_approved: "no",
  card_wording: {},
  // Days after a card charge fails before a notice is due, so the card processor's own retries come first.
  card_notice_after_days: 3,
  weekly_note_to: "",
};

export const SETTING_META: Record<keyof Settings, { label: string; description: string }> = {
  as_of: {
    label: "Today's date for the run",
    description: "The data room is a snapshot at 31 October 2026, so the tool treats that as today.",
  },
  stage_days: {
    label: "Reminder schedule",
    description: "Days relative to the due date: courtesy note, then first, second and final reminders.",
  },
  top_account_count: {
    label: "Top accounts that need a person",
    description: "Nothing goes to one of the largest accounts by ARR without a person reading it first.",
  },
  escalate_after_days: {
    label: "Escalate to VP Finance after",
    description: "Days past due at which an unpaid invoice goes to the VP Finance.",
  },
  credit_approval_limit: {
    label: "Credit approval limit",
    description: "Corrections above this amount need the VP Finance's sign-off.",
  },
  auto_send_stages: {
    label: "Stages that send without review",
    description:
      "None to begin with: every reminder is approved for the first two weeks. Courtesy and 7-day can be switched on once drafts are rarely edited.",
  },
  writeoff_days: {
    label: "Card write-off age",
    description: "Card invoices unpaid after this many days are written off automatically.",
  },
  writeoff_warning_days: {
    label: "Write-off warning window",
    description: "Warn this many days before a failed-card invoice is written off.",
  },
  paid_hold_days: {
    label: "How long an 'I've paid' hold lasts",
    description: "Working days before the invoice returns to the AR Specialist if no money has arrived.",
  },
  dispute_clock_days: {
    label: "Dispute decision clock",
    description: "Working days the account manager has to decide before it escalates.",
  },
  hold_lookback_days: {
    label: "Complaint look-back",
    description: "How far back a legal, regulator, chargeback or cancellation ticket keeps an account on hold.",
  },
  review_threshold: {
    label: "Value above which a person checks the AI Reader",
    description: "A ticket read that holds invoices worth this much or more is confirmed or corrected by a person.",
  },
  sender_name: {
    label: "Name that signs reminders",
    description: "Used where a template signs off with a person's name.",
  },
  payment_link_base: {
    label: "Payment link address",
    description: "The invoice number is added to the end. A placeholder until the real hosted-invoice address is known.",
  },
  daily_run: {
    label: "Daily run",
    description: "Reads new tickets, sorts every open invoice, writes dispute briefs and sends the automatic reminders. 5am Central.",
  },
  email_mode: {
    label: "Email delivery",
    description: "Test sends everything to the test inbox. Live sends to the billing contact and needs a verified sender address.",
  },
  min_days_between_reminders: {
    label: "Minimum days between reminders on one invoice",
    description: "Whatever stage has come up, an invoice is not chased again inside this gap.",
  },
  auto_min_reviewed_sends: {
    label: "Reviewed sends before a stage can go automatic",
    description: "How many reminders at a stage a person must have read and sent first.",
  },
  auto_min_working_days: {
    label: "Working days of review before a stage can go automatic",
    description: "Counted from the first reviewed send at that stage.",
  },
  auto_max_edit_rate_pct: {
    label: "Highest share edited before a stage can go automatic",
    description: "If people are still changing the wording more often than this, the template is not ready to send unread.",
  },
  reply_minutes_assumed: {
    label: "Minutes a day assumed for replies and chasing",
    description: "The plan's figure. The time log on the Disputes page is compared against it.",
  },
  person_only_alert_per_week: {
    label: "Warn when person-only reminders reach",
    description: "Second reminders, final notices and anything to a top account always need a person. A warning shows if they reach this many in a week.",
  },
  reminder_history_through: {
    label: "Earlier reminders on record through",
    description:
      "Set when a reminder-history file is loaded. Leave empty and nothing sends automatically. Enter a date by hand only if you are sure nothing was sent outside the tool before it.",
  },
  card_notice_approved: {
    label: "Failed-card wording approved",
    description: "The failed-card notice is draft wording written for this tool, not one of Ledgerline's templates. No notice can be sent until the VP Finance approves it.",
  },
  card_wording: {
    label: "Failed-card wording",
    description: "The VP Finance's edits to the failed-card notices. Changing the wording withdraws its approval.",
  },
  card_notice_after_days: {
    label: "Failed-card notice after",
    description: "Days after a card charge fails before a notice is due, so the card processor's own retries come first.",
  },
  weekly_note_to: {
    label: "Weekly note goes to",
    description: "The COO's email address for the Monday note. While email is in test mode it goes to the test inbox whatever is entered here.",
  },
  auto_send_wait_hours: {
    label: "Wait before an automatic reminder sends",
    description: "Hours a reminder sits in the queue before the daily run sends it, so a person can take it out.",
  },
};

/** The pay link shipped with the data room is made up. A reminder carrying it must not go to a customer. */
export function isPlaceholderLink(link: string | null | undefined): boolean {
  const l = String(link ?? "").trim();
  return !l || /\.example(\/|$)/.test(l) || !l.startsWith("https://");
}
