import Anthropic from "@anthropic-ai/sdk";
import { READ_MODEL } from "./read-tickets";

export type ToneResult = { ok: boolean; concerns: { quote: string; why: string }[] };

const SYSTEM = `You check a payment reminder that a member of Ledgerline's finance team has edited and is about to send to a customer. Ledgerline sells billing software to professional services firms.

You are given the invoice facts, the template wording the tool produced, and the edited email. Judge only what the edit changed or added; the template wording itself is approved.

Raise a concern when the edited email:
- threatens or pressures: suspension, legal action, collections agencies, added fees, deadlines with consequences, or anything a customer would read as a threat;
- blames, is sarcastic, or is curt in a way that would embarrass Ledgerline if forwarded;
- promises something finance cannot promise alone: a discount, a waiver, a credit, an extension or a payment plan;
- states a fact that contradicts the invoice facts given (wrong amount, invoice number, due date, company or person);
- claims earlier contact ("as discussed", "we have written several times") that the facts given do not support.

For each concern, quote the exact words and say in one short sentence why. If the edit is fine, return no concerns. Do not rewrite the email and do not comment on style, length or grammar.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["concerns"],
  properties: {
    concerns: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "why"],
        properties: { quote: { type: "string" }, why: { type: "string" } },
      },
    },
  },
};

export async function checkTone(input: {
  facts: string;
  templateSubject: string;
  templateBody: string;
  subject: string;
  body: string;
}): Promise<ToneResult & { usage: { input_tokens: number; output_tokens: number } }> {
  const client = new Anthropic();
  const res = await client.messages.create({
    model: READ_MODEL,
    max_tokens: 1200,
    system: SYSTEM,
    output_config: { format: { type: "json_schema", schema: SCHEMA as unknown as Record<string, unknown> } },
    messages: [
      {
        role: "user",
        content: `<invoice_facts>\n${input.facts}\n</invoice_facts>\n\n<template>\nSubject: ${input.templateSubject}\n\n${input.templateBody}\n</template>\n\n<edited_email>\nSubject: ${input.subject}\n\n${input.body}\n</edited_email>`,
      },
    ],
  });
  const block = res.content.find((c) => c.type === "text");
  let concerns: ToneResult["concerns"] = [];
  if (block && block.type === "text") {
    try {
      concerns = (JSON.parse(block.text) as { concerns?: ToneResult["concerns"] }).concerns ?? [];
    } catch {
      throw new Error("The check's reply could not be read.");
    }
  }
  // Keep only concerns that quote words really in the email.
  const text = `${input.subject}\n${input.body}`.replace(/\s+/g, " ");
  concerns = concerns.filter((c) => c.quote && text.includes(c.quote.replace(/\s+/g, " ").trim()));
  return { ok: concerns.length === 0, concerns, usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens } };
}
