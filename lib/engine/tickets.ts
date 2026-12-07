import type { Ticket, TicketRead } from "../types";

/**
 * First-pass ticket reading by rule. It catches tickets that cite an invoice
 * number and tickets with unmistakable escalation language. The AI read
 * replaces this for everything a rule cannot see.
 */
const HOLD_PATTERNS: { flag: string; re: RegExp }[] = [
  {
    flag: "legal",
    re: /\b(legal action|solicitors?|lawyers?|attorneys?|our insurers|recover(?:ing)? costs from you|small claims|breach of contract)\b/i,
  },
  {
    flag: "regulator",
    re: /\b(regulator|consumer affairs|professional body|ombudsman|trading standards|attorney general)\b/i,
  },
  {
    flag: "chargeback",
    re: /\b(charge ?back|contest(?:ing)? the charge|dispute (?:anything|it|this|the charge) with the card issuer|card issuer)\b/i,
  },
  {
    flag: "cancellation",
    re: /\b(notice of termination|terminating our|terminate our|termination of (?:services|our)|cancel(?:l?ing)? our (?:ledgerline |)(?:account|subscription|contract|agreement)|close our account|discontinuing ledgerline|will not be renewing|not (?:be )?renew(?:ing)? (?:our|the))\b/i,
  },
];

function sentenceAround(text: string, index: number): string {
  const start = Math.max(text.lastIndexOf(". ", index) + 2, text.lastIndexOf("\n", index) + 1, 0);
  let end = text.indexOf(". ", index);
  if (end === -1) end = text.length;
  return text.slice(start, Math.min(end + 1, start + 320)).trim();
}

export function readTicketByRule(t: Ticket): TicketRead | null {
  const text = `${t.subject ?? ""}. ${t.body ?? ""}`.replace(/\s+/g, " ");
  const refMatch = /INV-\d{5}/.exec(text);
  const flags: string[] = [];
  let trigger: string | null = null;
  for (const p of HOLD_PATTERNS) {
    const m = p.re.exec(text);
    if (m) {
      flags.push(p.flag);
      if (!trigger) trigger = sentenceAround(text, m.index);
    }
  }
  if (!refMatch && flags.length === 0) return null;
  return {
    ticket_id: t.ticket_id,
    is_dispute: Boolean(refMatch),
    withholding: /\b(not paying|won'?t be paying|wont be paying|hold off paying|payment is on hold|paused payment|not authoris|not authoriz|unable to process payment|we'll pay|we will pay|settle once|not before|won'?t pay)\b/i.test(text),
    invoice_ref: refMatch ? refMatch[0] : null,
    claim_type: null,
    claim_summary: (t.subject ?? "").trim() || null,
    is_complaint: Boolean(refMatch) || flags.length > 0,
    hold_flags: flags,
    trigger_sentence: trigger,
    source: "rule",
  };
}
