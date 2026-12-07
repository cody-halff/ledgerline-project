import type { Group } from "../types";

/**
 * The sorting rules, in the order they are applied. Each open invoice stops at
 * the first rule it meets. The status page diagram is drawn from this list, so
 * the picture and the behaviour cannot drift apart.
 */
export type Rule = {
  id: string;
  question: string;
  yes: Group;
  yesLabel: string;
  route: string;
  why: string;
};

export const RULES: Rule[] = [
  {
    id: "paid_check",
    question: "Has money that could be for this invoice already arrived?",
    yes: "cash_to_apply",
    yesLabel: "Cash to apply",
    route: "Hold the reminder. Propose the match, or ask the AR Specialist to pick.",
    why: "The last collections tool chased a customer who had already paid by wire.",
  },
  {
    id: "escalation_check",
    question: "Does the account have a legal, regulator, chargeback or cancellation ticket, or an open complaint?",
    yes: "on_hold",
    yesLabel: "On hold",
    route: "Hold the reminder. Flag to the Head of Support and the account manager.",
    why: "Policy: do not chase a customer with an open support escalation or complaint.",
  },
  {
    id: "dispute_check",
    question: "Is the customer disputing this invoice in a support ticket?",
    yes: "disputed",
    yesLabel: "Disputed",
    route: "Hold the reminder. Send a brief to the account manager for a decision.",
    why: "Policy: do not chase an invoice the customer has disputed.",
  },
  {
    id: "failed_card",
    question: "Did the card payment fail?",
    yes: "failed_card",
    yesLabel: "Failed card",
    route: "Card-update sequence, with a warning before the automatic write-off.",
    why: "Failed cards are rarely followed up and are written off at 150 days.",
  },
  {
    id: "not_due",
    question: "Is the invoice more than 5 days from its due date?",
    yes: "not_due",
    yesLabel: "Not due yet",
    route: "No action.",
    why: "The first touch is a courtesy note 5 days before the due date.",
  },
  {
    id: "person_check",
    question: "Top account, final notice, or more than 90 days overdue?",
    yes: "needs_person",
    yesLabel: "Needs a person",
    route: "Draft prepared. A person reads it before anything is sent.",
    why: "Policy: nothing goes to a top-50 account, and no final notice goes out, unread.",
  },
  {
    id: "clear",
    question: "Everything else",
    yes: "clear_to_chase",
    yesLabel: "Clear to chase",
    route: "Reminder drafted for the policy stage. Every one is approved before it sends, for now.",
    why: "No payment, dispute, complaint or sensitivity found.",
  },
];

export const GROUP_LABEL: Record<Group, string> = {
  cash_to_apply: "Cash to apply",
  disputed: "Disputed",
  on_hold: "On hold",
  failed_card: "Failed card",
  needs_person: "Needs a person",
  clear_to_chase: "Clear to chase",
  not_due: "Not due yet",
};
