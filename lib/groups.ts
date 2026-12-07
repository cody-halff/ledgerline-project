import type { Group } from "./types";

export const GROUP_STYLE: Record<Group, { bg: string; text: string; label: string; next: string }> = {
  disputed: {
    bg: "bg-dispute",
    text: "text-dispute",
    label: "Disputed",
    next: "Held. Account manager decides.",
  },
  cash_to_apply: {
    bg: "bg-cash",
    text: "text-cash",
    label: "Cash to apply",
    next: "Held. Money has arrived and needs applying.",
  },
  clear_to_chase: {
    bg: "bg-chase",
    text: "text-chase",
    label: "Clear to chase",
    next: "Reminder due. Approved before it sends.",
  },
  needs_person: {
    bg: "bg-person",
    text: "text-person",
    label: "Needs a person",
    next: "A person reads it before it sends.",
  },
  failed_card: {
    bg: "bg-card",
    text: "text-card",
    label: "Failed card",
    next: "Card-update sequence.",
  },
  on_hold: {
    bg: "bg-hold",
    text: "text-hold",
    label: "On hold",
    next: "Held. Head of Support and account manager.",
  },
  not_due: { bg: "bg-notdue", text: "text-muted", label: "Not due yet", next: "No action." },
};

export const STRIP_ORDER: Group[] = [
  "disputed",
  "cash_to_apply",
  "clear_to_chase",
  "needs_person",
  "failed_card",
  "on_hold",
];
