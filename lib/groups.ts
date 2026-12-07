import type { Group } from "./types";

export const GROUP_STYLE: Record<Group, { bg: string; text: string; label: string; next: string; about: string }> = {
  disputed: {
    bg: "bg-dispute",
    text: "text-dispute",
    label: "Disputed",
    next: "Held. Account manager decides.",
    about: "Customer is contesting the invoice in a support ticket. No reminder until the account manager decides.",
  },
  cash_to_apply: {
    bg: "bg-cash",
    text: "text-cash",
    label: "Cash to apply",
    next: "Held. Apply the receipt.",
    about: "A receipt has arrived that could be for the invoice. No reminder until it is applied or ruled out.",
  },
  clear_to_chase: {
    bg: "bg-chase",
    text: "text-chase",
    label: "Clear to chase",
    next: "Reminder due. Approve to send.",
    about: "No receipt, dispute or escalation found. Reminder follows the policy schedule.",
  },
  needs_person: {
    bg: "bg-person",
    text: "text-person",
    label: "Needs a person",
    next: "A person reads it first.",
    about: "Top account, final notice, or more than 90 days overdue. Nothing sends unread.",
  },
  failed_card: {
    bg: "bg-card",
    text: "text-card",
    label: "Failed card",
    next: "Card-update sequence.",
    about: "Card was declined. Card-update message, not an overdue reminder. Written off at 150 days.",
  },
  on_hold: {
    bg: "bg-hold",
    text: "text-hold",
    label: "On hold",
    next: "Held. Head of Support.",
    about: "Account has a legal, regulator, chargeback or cancellation ticket, or a complaint support has not closed. No reminder.",
  },
  not_due: {
    bg: "bg-notdue",
    text: "text-muted",
    label: "Not due yet",
    next: "No action.",
    about: "More than 5 days before the due date.",
  },
};

export const GROUP_ORDER: Group[] = [
  "disputed",
  "cash_to_apply",
  "clear_to_chase",
  "needs_person",
  "failed_card",
  "on_hold",
  "not_due",
];

export const STRIP_ORDER: Group[] = GROUP_ORDER.filter((g) => g !== "not_due");

export function isGroup(v: string): v is Group {
  return (GROUP_ORDER as string[]).includes(v);
}
