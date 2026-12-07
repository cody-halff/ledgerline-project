import Anthropic from "@anthropic-ai/sdk";
import { READ_MODEL } from "./read-tickets";

/** What the model takes out of the customer's own words. The arithmetic is done in code, not here. */
export type BriefRead = {
  customer_position: string;
  asks_for: "void_invoice" | "corrected_invoice" | "credit" | "refund" | "explanation" | "other";
  basis: "seats_total" | "seats_removed" | "percent_discount" | "fee_waived" | "tax" | "plan_or_period_change" | "refund_or_credit_owed" | "other";
  seats_claimed: number;
  seats_to_remove: number;
  discount_percent: number;
  discount_months: number;
  fee_named: string;
  record_conflicts: string[];
  to_check: string[];
};

export const BRIEF_VERSION = 1;
export const briefTag = () => `${READ_MODEL} / brief v${BRIEF_VERSION}`;

const SYSTEM = `You prepare a short brief for an account manager at Ledgerline, a company that sells billing software to professional services firms. A customer is disputing one of Ledgerline's invoices in a support ticket. The account manager must decide whether the customer is right.

You are given the customer's ticket or tickets, the invoice as recorded, and the contract terms in force when it was issued. Finance's records hold the invoice total and the contract terms only. They do NOT hold the invoice's line items, taxes or fees.

Record:
- customer_position: two sentences at most, third person, plain words. What the customer says is wrong and why they think so.
- asks_for: what they want done.
- basis: the kind of claim.
- seats_claimed: if the customer states how many seats or users they should be billed for in total, that number. Otherwise 0.
- seats_to_remove: if the customer states a number of seats that should come off the invoice, that number. Otherwise 0.
- discount_percent: if the customer says a percentage discount was agreed, that percentage. Otherwise 0.
- discount_months: the number of months that discount was to apply for, if stated. Otherwise 0.
- fee_named: the fee the customer says should not be charged, in their words. Otherwise an empty string.
- record_conflicts: each place where what the customer describes does not match the invoice or contract facts given (for example they quote a seat count, plan, billing period, tax or fee that the records do not show). One short sentence each. Empty if none.
- to_check: up to four specific things the account manager should look at or ask for before deciding, most useful first. Name the person, document or system where the ticket points to one (for example "the sales rep's notes from the March call", "a user export from the customer's workspace"). No generic advice.

Use only numbers the customer wrote. Never work out amounts yourself and never say who is right.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "customer_position",
    "asks_for",
    "basis",
    "seats_claimed",
    "seats_to_remove",
    "discount_percent",
    "discount_months",
    "fee_named",
    "record_conflicts",
    "to_check",
  ],
  properties: {
    customer_position: { type: "string" },
    asks_for: { type: "string", enum: ["void_invoice", "corrected_invoice", "credit", "refund", "explanation", "other"] },
    basis: {
      type: "string",
      enum: ["seats_total", "seats_removed", "percent_discount", "fee_waived", "tax", "plan_or_period_change", "refund_or_credit_owed", "other"],
    },
    seats_claimed: { type: "integer" },
    seats_to_remove: { type: "integer" },
    discount_percent: { type: "number" },
    discount_months: { type: "integer" },
    fee_named: { type: "string" },
    record_conflicts: { type: "array", items: { type: "string" } },
    to_check: { type: "array", items: { type: "string" } },
  },
};

export async function readForBrief(input: { tickets: string; facts: string }): Promise<{ read: BriefRead; usage: { input_tokens: number; output_tokens: number } }> {
  const client = new Anthropic();
  const res = await client.messages.create({
    model: READ_MODEL,
    max_tokens: 1500,
    system: SYSTEM,
    output_config: { format: { type: "json_schema", schema: SCHEMA as unknown as Record<string, unknown> } },
    messages: [{ role: "user", content: `<records>\n${input.facts}\n</records>\n\n${input.tickets}` }],
  });
  const block = res.content.find((c) => c.type === "text");
  if (!block || block.type !== "text") throw new Error("The brief came back empty.");
  let read: BriefRead;
  try {
    read = JSON.parse(block.text) as BriefRead;
  } catch {
    throw new Error("The brief could not be read.");
  }
  return { read, usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens } };
}
