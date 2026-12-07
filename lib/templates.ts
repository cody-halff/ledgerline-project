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

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (iso: string) => (iso ? `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}` : "");
export const money = (n: number) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export type Draft = {
  invoice_id: string;
  stage: ReminderStage;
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
  if (!isReminderStage(state.stage)) return null;
  const t = TEMPLATES[state.stage];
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
    stage: state.stage,
    template: t.name,
    to_name: recipient?.name ?? null,
    to_email: recipient?.email ?? null,
    subject: fill(t.subject),
    body: fill(t.body),
    amount_text: amount,
    caution: t.caution ?? null,
  };
}
