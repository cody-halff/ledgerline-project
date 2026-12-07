import type { Group, InvoiceState } from "../types";

export type GroupTotals = Record<Group, { count: number; amount: number; overdueCount: number; overdueAmount: number }>;

const GROUPS: Group[] = [
  "cash_to_apply",
  "disputed",
  "on_hold",
  "failed_card",
  "needs_person",
  "clear_to_chase",
  "not_due",
];

export function summarise(states: InvoiceState[]) {
  const groups = Object.fromEntries(
    GROUPS.map((g) => [g, { count: 0, amount: 0, overdueCount: 0, overdueAmount: 0 }]),
  ) as GroupTotals;
  let open = 0;
  let openAmount = 0;
  let overdue = 0;
  let overdueAmount = 0;
  const overdueCustomers = new Set<string>();
  let autoSend = 0;
  let personRead = 0;
  let toApprove = 0;
  for (const s of states) {
    const amt = Number(s.detail.amount ?? 0);
    open += 1;
    openAmount += amt;
    groups[s.grp].count += 1;
    groups[s.grp].amount += amt;
    if (s.is_overdue) {
      overdue += 1;
      overdueAmount += amt;
      overdueCustomers.add(s.customer_id);
      groups[s.grp].overdueCount += 1;
      groups[s.grp].overdueAmount += amt;
    }
    if (s.grp === "clear_to_chase" && s.detail.auto_send === true) autoSend += 1;
    if (s.grp === "clear_to_chase" && s.stage !== "grace" && s.detail.auto_send !== true) toApprove += 1;
    if (s.grp === "needs_person") personRead += 1;
  }
  return {
    open,
    openAmount,
    overdue,
    overdueAmount,
    overdueCustomers: overdueCustomers.size,
    groups,
    autoSend,
    personRead,
    toApprove,
  };
}
