import Anthropic from "@anthropic-ai/sdk";
import type { Invoice, Ticket, TicketRead } from "../types";

export const READ_MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

/**
 * Raise this whenever the instruction below changes. Every stored read carries the tag it was made
 * with, and a read with an older tag is redone on the next refresh, so nobody has to remember to re-run it.
 */
export const READER_VERSION = 2;
export const readerTag = () => `${READ_MODEL} / instruction v${READER_VERSION}`;

/** A read the finance team overruled. Shown to the reader as a worked example on later reads. */
export type Correction = { subject: string; body: string; flagged_as: string; note: string | null };

function systemWith(corrections: Correction[]): string {
  if (corrections.length === 0) return SYSTEM;
  const examples = corrections
    .map(
      (c) =>
        `<correction>\nTicket subject: ${c.subject}\nTicket: ${c.body}\nYou flagged it as: ${c.flagged_as}\nFinance decided: not a reason to hold the invoice.${c.note ? `\nTheir reason: ${c.note}` : ""}\n</correction>`,
    )
    .join("\n");
  return `${SYSTEM}\n\nLedgerline's finance team has reviewed some of your earlier reads and overruled these. Apply the same judgement to tickets like them.\n${examples}`;
}

const SYSTEM = `You read customer support tickets for the finance team at Ledgerline, a company that sells billing software to professional services firms (consultancies, law firms, architects, agencies, accountants).

Finance chases Ledgerline's own unpaid invoices. Before chasing, they need to know whether the customer is contesting what Ledgerline billed them, and whether the account has an escalation that means nobody should chase at all. They cannot see the support system, so you are their eyes.

The hard part: customers use Ledgerline to bill THEIR OWN clients. Most tickets are about that: how to do something in the product, a bug, an invoice the customer sent to one of their clients, a refund the customer wants to give a client. Those are not finance's concern. Finance cares only about (a) the customer's own Ledgerline subscription bill and (b) escalations against Ledgerline.

For each ticket, decide:

- about_own_bill: true only if the ticket concerns what Ledgerline charged this customer (their subscription invoice, seats billed, a fee, tax, a discount, a renewal price, a duplicate charge by Ledgerline, a refund owed by Ledgerline).
- is_dispute: true if the customer says something Ledgerline billed them is wrong, or asks for it to be corrected, credited, reissued or voided. A neutral question about how billing works is not a dispute.
- withholding: true if they say or clearly imply they will not pay until it is fixed.
- invoice_ref: the Ledgerline invoice being contested. Use an invoice number written in the ticket if there is one. If none is written but the ticket is clearly about one of the customer's open invoices listed with the ticket, give that invoice's number. Otherwise null. Never guess between several plausible invoices: give null.
- claim_type: one of seat_count, discount_not_applied, fee_should_be_waived, tax, plan_or_billing_period, price_increase, duplicate_charge, cancelled_item_still_billed, refund_owed, other, none.
- claim_summary: one plain sentence saying what the customer claims and what they want, in the third person. Empty string if not about their own bill and no escalation.
- is_complaint: true if the customer is unhappy with Ledgerline about something unresolved (a billing error, a broken promise, slow support, a failure that hurt them). A polite how-to question, a routine change request or a bug report without frustration is not a complaint.
- hold_flags: any of
    legal: threatens or mentions legal action, solicitors, insurers or recovering costs AGAINST LEDGERLINE.
    regulator: has complained or may report to a regulator, consumer body or professional body ABOUT LEDGERLINE, or must report an incident Ledgerline caused.
    chargeback: has disputed, or says they may dispute, a LEDGERLINE charge with their card issuer or bank.
    cancellation: gives notice, asks to cancel or close their Ledgerline account, or says they are leaving.
  Do not flag when these words appear innocently: an attorney who is one of the customer's staff, a question about how the product handles the customer's clients' chargebacks, cancelling one feature or module, removing a user, or closing one office's or entity's sub-account while the main account carries on.
- trigger_sentence: for any hold flag or dispute, the single sentence from the ticket that best shows it, copied exactly. Otherwise an empty string.

Be literal and conservative. If a ticket is ambiguous, prefer false and null: a person reviews everything you flag, and a wrong flag wastes their time, but do not miss a customer who plainly says they will not pay or plainly threatens to leave or escalate.`;

const READ_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reads"],
  properties: {
    reads: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "ticket_id",
          "about_own_bill",
          "is_dispute",
          "withholding",
          "invoice_ref",
          "claim_type",
          "claim_summary",
          "is_complaint",
          "hold_flags",
          "trigger_sentence",
        ],
        properties: {
          ticket_id: { type: "string" },
          about_own_bill: { type: "boolean" },
          is_dispute: { type: "boolean" },
          withholding: { type: "boolean" },
          invoice_ref: { type: "string", description: "Invoice number such as INV-25730, or an empty string when there is none." },
          claim_type: {
            type: "string",
            enum: [
              "seat_count",
              "discount_not_applied",
              "fee_should_be_waived",
              "tax",
              "plan_or_billing_period",
              "price_increase",
              "duplicate_charge",
              "cancelled_item_still_billed",
              "refund_owed",
              "other",
              "none",
            ],
          },
          claim_summary: { type: "string" },
          is_complaint: { type: "boolean" },
          hold_flags: { type: "array", items: { type: "string", enum: ["legal", "regulator", "chargeback", "cancellation"] } },
          trigger_sentence: { type: "string" },
        },
      },
    },
  },
} as const;

type ModelRead = {
  ticket_id: string;
  about_own_bill: boolean;
  is_dispute: boolean;
  withholding: boolean;
  invoice_ref: string;
  claim_type: string;
  claim_summary: string;
  is_complaint: boolean;
  hold_flags: string[];
  trigger_sentence: string;
};

export type ReadUsage = { input_tokens: number; output_tokens: number; calls: number };

async function readBatch(
  client: Anthropic,
  tickets: Ticket[],
  openByCustomer: Map<string, Invoice[]>,
  system: string,
): Promise<{ reads: TicketRead[]; usage: ReadUsage }> {
  const blocks = tickets
    .map((t) => {
      const open = (t.customer_id && openByCustomer.get(t.customer_id)) || [];
      const invoices = open.length
        ? open.map((i) => `${i.invoice_id} $${i.amount} issued ${i.issue_date} due ${i.due_date} (${i.status})`).join("; ")
        : "none";
      return `<ticket id="${t.ticket_id}" created="${t.created_at.slice(0, 10)}" zendesk_status="${t.status}">\nCustomer's open Ledgerline invoices: ${invoices}\nSubject: ${t.subject ?? ""}\n${t.body ?? ""}\n</ticket>`;
    })
    .join("\n\n");

  const res = await client.messages.create({
    model: READ_MODEL,
    max_tokens: 6000,
    system,
    output_config: { format: { type: "json_schema", schema: READ_SCHEMA as unknown as Record<string, unknown> } },
    messages: [{ role: "user", content: `Read these ${tickets.length} tickets and record one reading for each.\n\n${blocks}` }],
  });

  const textBlock = res.content.find((c) => c.type === "text");
  let raw: ModelRead[] = [];
  if (textBlock && textBlock.type === "text") {
    try {
      raw = (JSON.parse(textBlock.text) as { reads?: ModelRead[] }).reads ?? [];
    } catch {
      throw new Error("The model's reply was not valid JSON.");
    }
  }
  const wanted = new Set(tickets.map((t) => t.ticket_id));
  const openIds = new Set([...openByCustomer.values()].flat().map((i) => i.invoice_id));
  const byId = new Map(tickets.map((t) => [t.ticket_id, t]));

  const reads: TicketRead[] = raw
    .filter((r) => wanted.has(r.ticket_id))
    .map((r) => {
      const t = byId.get(r.ticket_id)!;
      // Guard: an invoice reference only counts if it is one of this customer's open invoices
      // or is written in the ticket itself. The model never gets to invent one.
      const text = `${t.subject ?? ""} ${t.body ?? ""}`;
      const own = (t.customer_id && openByCustomer.get(t.customer_id)) || [];
      const ref =
        r.invoice_ref && (text.includes(r.invoice_ref) || own.some((i) => i.invoice_id === r.invoice_ref)) && openIds.has(r.invoice_ref)
          ? r.invoice_ref
          : r.invoice_ref && text.includes(r.invoice_ref)
            ? r.invoice_ref
            : null;
      // Guard: the quoted sentence must really be in the ticket.
      const quote = r.trigger_sentence && text.replace(/\s+/g, " ").includes(r.trigger_sentence.replace(/\s+/g, " ").trim()) ? r.trigger_sentence.trim() : null;
      return {
        ticket_id: r.ticket_id,
        is_dispute: Boolean(r.is_dispute && r.about_own_bill),
        withholding: Boolean(r.withholding),
        invoice_ref: ref,
        claim_type: r.claim_type === "none" ? null : r.claim_type,
        claim_summary: r.claim_summary || null,
        is_complaint: Boolean(r.is_complaint),
        hold_flags: Array.isArray(r.hold_flags) ? r.hold_flags : [],
        trigger_sentence: quote,
        source: "ai" as const,
        model: readerTag(),
      };
    });

  return {
    reads,
    usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, calls: 1 },
  };
}

/** Reads tickets in small batches, a few batches at a time. Tickets the model skips are simply not returned. */
export async function readTickets(
  tickets: Ticket[],
  openInvoices: Invoice[],
  options: { batchSize?: number; concurrency?: number; corrections?: Correction[] } = {},
): Promise<{ reads: TicketRead[]; usage: ReadUsage; errors: string[] }> {
  const client = new Anthropic();
  const batchSize = options.batchSize ?? 10;
  const concurrency = options.concurrency ?? 6;
  const system = systemWith(options.corrections ?? []);
  const openByCustomer = new Map<string, Invoice[]>();
  for (const i of openInvoices) openByCustomer.set(i.customer_id, [...(openByCustomer.get(i.customer_id) ?? []), i]);

  const batches: Ticket[][] = [];
  for (let i = 0; i < tickets.length; i += batchSize) batches.push(tickets.slice(i, i + batchSize));

  const reads: TicketRead[] = [];
  const usage: ReadUsage = { input_tokens: 0, output_tokens: 0, calls: 0 };
  const errors: string[] = [];
  for (let i = 0; i < batches.length; i += concurrency) {
    const settled = await Promise.allSettled(batches.slice(i, i + concurrency).map((b) => readBatch(client, b, openByCustomer, system)));
    for (const s of settled) {
      if (s.status === "fulfilled") {
        reads.push(...s.value.reads);
        usage.input_tokens += s.value.usage.input_tokens;
        usage.output_tokens += s.value.usage.output_tokens;
        usage.calls += 1;
      } else {
        errors.push(s.reason instanceof Error ? s.reason.message : String(s.reason));
      }
    }
  }
  return { reads, usage, errors };
}
