import type { InvoiceState, Settings } from "./types";

export type ReminderStage = "courtesy" | "7-day" | "21-day" | "45-day";

/**
 * Ledgerline's own reminder templates, copied word for word from data/collections_templates.md
 * (the finance template library). The tool fills them in; it does not rewrite them.
 */
export const TEMPLATES: Record<ReminderStage, { name: string; subject: string; body: string; caution?: string }> = {
  courtesy: {
    name: "Courtesy reminder, 5 days before due",
    subject: "Ledgerline invoice {{invoice_number}} due {{due_date}}",
    body: `Hi {{first_name}},

A quick heads-up that invoice {{invoice_number}} for {{amount}} is due on {{due_date}}.

If {{company}} pays by card on file, there's nothing you need to do. We'll charge it on the due date. If you pay by bank transfer, our remittance details are on the invoice and under Settings > Billing.

If anything looks off, like the seat count, plan or billing contact, just reply here before the due date and we'll fix it rather than have you pay the wrong amount.

Thanks,
Ledgerline Billing
billing@ledgerline.com`,
  },
  "7-day": {
    name: "First reminder, 7 days past due",
    subject: "Overdue: invoice {{invoice_number}}",
    body: `Dear {{first_name}},

Our records indicate that invoice {{invoice_number}} in the amount of {{amount}}, which was due on {{due_date}}, remains outstanding.

We kindly request that payment be remitted at your earliest convenience. Payment may be made by card or bank transfer via the link on the invoice.

Should payment have already been sent, please disregard this notice and accept our thanks. If there is a query regarding the invoice, please contact the Billing team at billing@ledgerline.com.

Regards,
Accounts Receivable
Ledgerline, Inc.`,
  },
  "21-day": {
    name: "Second reminder, 21 days past due",
    subject: "Invoice {{invoice_number}} is now 21 days overdue",
    body: `Hi {{first_name}},

I'm following up on invoice {{invoice_number}} for {{amount}}, which was due on {{due_date}} and is still unpaid.

I know these sometimes get stuck in an approval queue or go to someone who's left. If that's what happened, let me know who should be getting our invoices and I'll update the billing contact for {{company}}.

If there's a problem with the invoice itself, or you need to split the payment, reply and we can work something out. Otherwise, you can pay here: {{payment_link}}

Thanks,
{{sender_name}}
Ledgerline Billing`,
  },
  "45-day": {
    name: "Final reminder, 45 days past due",
    subject: "FINAL NOTICE: account suspension - invoice {{invoice_number}}",
    body: `{{first_name}},

Invoice {{invoice_number}} for {{amount}} is now 45 days past due. We have contacted you several times without a response.

If full payment is not received within 5 business days, we will suspend access to Ledgerline for all users at {{company}}, including your client portal, and refer the balance to a third-party collections agency. Any costs of collection will be added to your balance.

We would prefer not to take these steps, but continued non-payment leaves us no choice.

Pay now: {{payment_link}}

Ledgerline Accounts Receivable`,
    caution:
      "Ledgerline's own final-notice template threatens suspension and a collections agency, and says the customer was contacted several times. Check both are true and intended before sending.",
  },
};

export const isReminderStage = (s: unknown): s is ReminderStage => typeof s === "string" && s in TEMPLATES;

export type CardStage = "card" | "card-last";
export type DraftStage = ReminderStage | CardStage;

/**
 * Failed-card notices. These are NOT Ledgerline templates: the finance template library has none for a
 * failed card, so this wording was drafted for the tool. It makes no threat (the collections policy
 * forbids threatening suspension without the VP Finance's sign-off) and it cannot be sent until the
 * VP Finance has approved it. A person sends every one; it is never automatic.
 */
export const CARD_TEMPLATES: Record<CardStage, { name: string; subject: string; body: string }> = {
  card: {
    name: "Failed-card notice (draft wording)",
    subject: "We couldn't charge your card for invoice {{invoice_number}}",
    body: `Hi {{first_name}},

We tried to charge the card on file for invoice {{invoice_number}} ({{amount}}) on {{due_date}} and the payment didn't go through. This usually means the card has expired or been replaced.

You can update the card, or pay another way, here: {{payment_link}}

If you think the charge did go through, or something on the invoice looks wrong, just reply and we'll look into it.

Thanks,
{{sender_name}}
Ledgerline Billing`,
  },
  "card-last": {
    name: "Failed-card notice, second and last (draft wording)",
    subject: "Invoice {{invoice_number}} is still unpaid: card not charged",
    body: `Hi {{first_name}},

I'm following up on invoice {{invoice_number}} for {{amount}}. We still haven't been able to charge the card on file, and the invoice has been unpaid since {{due_date}}.

I know card details change and these notices can go to someone who has moved on. If that's what happened, let me know who should be getting our invoices and I'll update the billing contact for {{company}}.

You can update the card, or pay another way, here: {{payment_link}}

If it would be easier to sort out by phone, reply with a good time and I'll call.

Thanks,
{{sender_name}}
Ledgerline Billing`,
  },
};
export const isCardStage = (s: unknown): s is CardStage => typeof s === "string" && s in CARD_TEMPLATES;

/** The wording in force for a failed-card notice: the VP Finance's edit if there is one, otherwise the tool's draft. */
export function cardTemplate(stage: CardStage, settings: Settings): { name: string; subject: string; body: string; edited: boolean } {
  const own = settings.card_wording?.[stage];
  const base = CARD_TEMPLATES[stage];
  return own && own.subject.trim() && own.body.trim() ? { name: base.name.replace(" (draft wording)", ""), subject: own.subject, body: own.body, edited: true } : { ...base, edited: false };
}

const FIELDS = ["invoice_number", "amount", "due_date", "first_name", "company", "payment_link", "sender_name"];
/** Reasons a failed-card wording cannot be saved: it would go out wrong on every invoice. */
export function cardWordingProblems(w: { subject: string; body: string }): string[] {
  const text = `${w.subject}\n${w.body}`;
  const problems: string[] = [];
  if (!w.subject.trim() || !w.body.trim()) problems.push("The subject and the message cannot be empty.");
  for (const need of ["invoice_number", "amount", "payment_link"]) {
    if (!text.includes(`{{${need}}}`)) problems.push(`Keep {{${need}}} somewhere in the wording, so each notice says which invoice, how much and where to pay.`);
  }
  const unknown = [...text.matchAll(/\{\{(\w*)\}\}/g)].map((m) => m[1]).filter((k) => !FIELDS.includes(k));
  if (unknown.length) problems.push(`These fields are not ones the tool can fill in: ${[...new Set(unknown)].map((k) => `{{${k}}}`).join(", ")}.`);
  if (/\{\{|\}\}/.test(text.replace(/\{\{\w+\}\}/g, ""))) problems.push("A field has unmatched braces.");
  return problems;
}
/** Words the collections policy says need the VP Finance's sign-off. Shown as a caution, not refused: the VP Finance is the editor. */
export function cardWordingCautions(w: { subject: string; body: string }): string[] {
  const hits = [...`${w.subject} ${w.body}`.matchAll(/\b(suspend\w*|collections agency|legal action|terminat\w*|final notice)\b/gi)].map((m) => m[1].toLowerCase());
  return [...new Set(hits)];
}

/** Which failed-card notice is due, if any: none in the first days after the failure, none once past the write-off age. */
export function cardStageFor(daysPastDue: number, settings: Settings): CardStage | null {
  const daysLeft = settings.writeoff_days - daysPastDue;
  if (daysLeft <= 0 || daysPastDue < settings.card_notice_after_days) return null;
  return daysLeft <= settings.writeoff_warning_days ? "card-last" : "card";
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (iso: string) => (iso ? `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}` : "");
export const money = (n: number) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export type Draft = {
  invoice_id: string;
  stage: DraftStage;
  template: string;
  to_name: string | null;
  to_email: string | null;
  subject: string;
  body: string;
  /** Facts the edited text is checked against. */
  amount_text: string;
  caution: string | null;
};

/** Fills the stage's template for one invoice. Pure: the same invoice always gives the same draft. */
export function buildDraft(state: InvoiceState, settings: Settings): Draft | null {
  const stage: DraftStage | null = state.grp === "failed_card" ? cardStageFor(state.days_past_due, settings) : isReminderStage(state.stage) ? state.stage : null;
  if (!stage) return null;
  const t: { name: string; subject: string; body: string; caution?: string } = isCardStage(stage) ? cardTemplate(stage, settings) : TEMPLATES[stage];
  const d = state.detail as Record<string, unknown>;
  const recipient = d.recipient as { name?: string; email?: string } | null | undefined;
  const amount = money(Number(d.amount ?? 0));
  const values: Record<string, string> = {
    invoice_number: state.invoice_id,
    amount,
    due_date: longDate(String(d.due_date ?? "")),
    first_name: recipient?.name?.split(" ")[0] || "there",
    company: String(d.customer_name ?? ""),
    payment_link: `${settings.payment_link_base}${state.invoice_id}`,
    sender_name: settings.sender_name,
  };
  const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => values[key] ?? `{{${key}}}`);
  return {
    invoice_id: state.invoice_id,
    stage,
    template: t.name,
    to_name: recipient?.name ?? null,
    to_email: recipient?.email ?? null,
    subject: fill(t.subject),
    body: fill(t.body),
    amount_text: amount,
    caution: t.caution ?? null,
  };
}
