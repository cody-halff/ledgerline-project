import { DisputeList, type DisputeItem } from "@/components/DisputeList";
import { Shell } from "@/components/Shell";
import { TimeLog } from "@/components/TimeLog";
import { db } from "@/lib/db";
import { clockDeadline, getDisputeRows, isPast, recurrence, type Brief } from "@/lib/disputes";
import { emailStatus } from "@/lib/email";
import { dayCount, shortDate, usd } from "@/lib/format";
import { getLatestRun, getStates, getTicketsForCustomers } from "@/lib/read";
import { getSettings } from "@/lib/run";
import type { TicketRead } from "@/lib/types";

export const dynamic = "force-dynamic";

type D = Record<string, unknown>;
const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

const CLAIM: Record<string, string> = {
  seats_total: "Seat count",
  seats_removed: "Seats that should come off",
  percent_discount: "Discount not applied",
  fee_waived: "Fee should be waived",
  tax: "Tax",
  plan_or_period_change: "Plan or billing period",
  refund_or_credit_owed: "Refund or credit owed",
  other: "Other",
};
const ASKS: Record<string, string> = {
  void_invoice: "The invoice withdrawn",
  corrected_invoice: "A corrected invoice",
  credit: "A credit",
  refund: "A refund",
  explanation: "An explanation",
  other: "Something else: see the ticket",
};

function readLabel(r: TicketRead | undefined): string {
  if (!r) return "not read";
  const parts: string[] = [];
  if (r.is_dispute) parts.push(`disputes ${r.invoice_ref ?? "a bill"}`);
  if (r.hold_flags?.length) parts.push(r.hold_flags.join(", "));
  if (r.is_complaint && parts.length === 0) parts.push("complaint");
  return parts.length ? parts.join("; ") : "nothing for finance";
}

export default async function DisputesPage(props: { searchParams: Promise<{ invoice?: string }> }) {
  const { invoice } = await props.searchParams;
  const run = await getLatestRun();
  if (!run) {
    return (
      <Shell run={null} current="disputes">
        <h1 className="text-xl font-semibold tracking-tight">Disputes</h1>
        <p className="mt-2 text-[13px] text-muted">Load the data room from the overview first.</p>
      </Shell>
    );
  }
  const [settings, states, rows] = await Promise.all([getSettings(), getStates(), getDisputeRows()]);
  const rowById = new Map(rows.map((r) => [r.invoice_id, r]));
  const stateById = new Map(states.map((s) => [s.invoice_id, s]));
  const open = states.filter((s) => s.grp === "disputed");
  const closedIds = rows.filter((r) => r.status === "corrected" || r.status === "stands").map((r) => r.invoice_id);
  const all = [...open, ...closedIds.flatMap((id) => (stateById.get(id) && !open.some((s) => s.invoice_id === id) ? [stateById.get(id)!] : []))];

  const customerIds = [...new Set(all.map((s) => s.customer_id))];
  const tickets = await getTicketsForCustomers(customerIds);
  const ticketsByCustomer = new Map<string, D[]>();
  for (const t of tickets) ticketsByCustomer.set(String(t.customer_id), [...(ticketsByCustomer.get(String(t.customer_id)) ?? []), t]);
  const reads = new Map<string, TicketRead>();
  const ticketIds = tickets.map((t) => String(t.ticket_id));
  for (let i = 0; i < ticketIds.length; i += 150) {
    const { data, error } = await db().from("ticket_reads").select("*").in("ticket_id", ticketIds.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as TicketRead[]) reads.set(r.ticket_id, r);
  }
  // Every invoice these customers have had, to see whether a disputed charge repeats.
  const ledger = new Map<string, { invoice_id: string; issue_date: string; amount: number; status: string }[]>();
  for (let i = 0; i < customerIds.length; i += 50) {
    const { data, error } = await db().from("invoices").select("invoice_id,customer_id,issue_date,amount,status").in("customer_id", customerIds.slice(i, i + 50)).limit(5000);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      const key = String(r.customer_id);
      ledger.set(key, [...(ledger.get(key) ?? []), { invoice_id: String(r.invoice_id), issue_date: String(r.issue_date), amount: Number(r.amount), status: String(r.status) }]);
    }
  }
  const stamp = (v: unknown) => String(v ?? "").replace("T", " ");
  const day = (v: unknown) => shortDate(stamp(v).slice(0, 10));
  const appUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "ledgerline-project.vercel.app"}`;

  const items = all
    .map((s) => {
      const d = s.detail as D;
      const row = rowById.get(s.invoice_id);
      const brief = (row?.brief ?? {}) as Partial<Brief>;
      const status = row?.status ?? "to_decide";
      const amount = Number(d.original_amount ?? d.amount ?? 0);
      const owner = String(d.account_manager ?? "Account manager");
      const ids = row?.ticket_ids?.length ? row.ticket_ids : ((d.ticket_ids as string[] | undefined) ?? []);
      const first = (ticketsByCustomer.get(s.customer_id) ?? []).find((t) => String(t.ticket_id) === ids[0]);
      const ticketAge = first ? Math.floor((Date.parse(`${settings.as_of}T00:00:00Z`) - Date.parse(`${stamp(first.created_at).slice(0, 10)}T00:00:00Z`)) / 86_400_000) : null;
      const a = brief.arithmetic ?? null;
      const credit = brief.credit ?? null;
      const deadline = row?.sent_to_owner_at ? clockDeadline(row.sent_to_owner_at, settings.dispute_clock_days) : null;
      const clockLate = status === "to_decide" && isPast(deadline);
      const clock =
        status !== "to_decide"
          ? status === "to_approve"
            ? `Decided ${day(row?.decided_at)}`
            : `Approved ${day(row?.approved_at ?? row?.decided_at)}`
          : deadline
            ? `${clockLate ? "Overdue: decision was due" : "Decision due"} ${shortDate(deadline.toISOString().slice(0, 10))}`
            : `Brief not sent yet. Ticket open ${ticketAge ?? "?"} days`;
      const decidedCredit = row?.credit ?? null;
      const outcome =
        status === "stands"
          ? `${row?.decided_by ?? owner} decided the invoice stands, ${day(row?.decided_at)}. The hold is released.${row?.decision_note ? ` Reason: ${row.decision_note}` : ""}`
          : status === "corrected"
            ? `Corrected invoice for ${money(row?.corrected_amount ?? 0)} issued ${day(row?.closed_at)}: a credit of ${money(decidedCredit ?? 0)}, decided by ${row?.decided_by ?? owner}${row?.approved_by ? `, approved by ${row.approved_by}` : ""}.`
            : status === "to_approve" || status === "to_reissue"
              ? `${row?.decided_by ?? owner} decided the customer is right: credit ${money(decidedCredit ?? 0)}, corrected invoice ${money(row?.corrected_amount ?? 0)}.${row?.approved_by ? ` Approved by ${row.approved_by}.` : ""}${row?.decision_note ? ` Reason: ${row.decision_note}` : ""}`
              : null;
      const signOff =
        credit === null
          ? `Any credit above ${money(settings.credit_approval_limit)} needs the VP Finance.`
          : credit > settings.credit_approval_limit
            ? `Above the ${money(settings.credit_approval_limit)} limit: the VP Finance signs off.`
            : `Within the ${money(settings.credit_approval_limit)} limit: no further sign-off.`;
      const matchLine = !a
        ? "No contract record was found for this customer."
        : a.matches
          ? "The invoice equals the contract. So this is not a billing slip: either the contract terms are in question, or the customer is describing lines finance's records do not hold."
          : `The invoice differs from the contract by ${money(Math.abs(a.invoiced - a.expected))}.`;
      const arithmetic = a
        ? [
            { label: "Contract term", value: `${shortDate(a.term.slice(0, 10))} to ${shortDate(a.term.slice(14))}${a.change ? `, ${a.change}` : ""}` },
            { label: "Plan", value: a.plan },
            { label: "Seats", value: String(a.seats) },
            { label: "Price per seat per month", value: money(a.price) },
            { label: "Months on this invoice", value: String(a.months) },
            { label: "Seat charge", value: money(a.seatCharge) },
            { label: "Platform fee", value: money(a.platformFee) },
            { label: "Contract total", value: money(a.expected) },
            { label: "Invoice total", value: money(a.invoiced) },
          ]
        : [{ label: "Invoice total", value: money(amount) }];
      const rec = recurrence({ credit, arithmetic: a }, { invoice_id: s.invoice_id, amount }, ledger.get(s.customer_id) ?? []);
      const recurring = rec
        ? `This customer is billed every ${rec.everyMonths === 1 ? "month" : `${rec.everyMonths} months`}, so the same credit would apply to each of the ${rec.inTerm} invoices in this contract term: ${money(rec.termCredit)} in all. ${rec.issued} ${rec.issued === 1 ? "has" : "have"} been issued at this amount so far (${money(rec.issuedCredit)}), ${rec.paid} of them already paid.`
        : null;
      const carriedFrom = (d.carried_from as string | null) ?? null;
      const quote = (d.quote as string | null) ?? null;
      const position = brief.customer_position ?? s.reason;
      const briefText = [
        `${owner.split(" ")[0]},`,
        "",
        `${d.customer_name} is disputing invoice ${s.invoice_id} for ${money(amount)} (${dayCount(s.days_past_due).toLowerCase()}). It is on hold and will not be chased until you decide.`,
        "",
        `What they say: ${position}`,
        quote ? `In their words: "${quote}" (${ids[0]}, ${day(first?.created_at)})` : "",
        `They want: ${(ASKS[brief.asks_for ?? "other"] ?? "").toLowerCase()}.`,
        "",
        a
          ? `Invoice against contract: ${a.plan}, ${a.seats} seats at ${money(a.price)} for ${a.months} months${a.platformFee ? ` plus a ${money(a.platformFee)} platform fee` : ""} is ${money(a.expected)}. The invoice is ${money(a.invoiced)}. ${a.matches ? "They match." : "They do not match."}`
          : "No contract record was found.",
        ...(brief.record_conflicts ?? []).map((c) => `Does not match our records: ${c}`),
        "",
        credit !== null ? `If they are right: a credit of ${money(credit)}, corrected invoice ${money(brief.corrected ?? 0)}. ${brief.creditHow ?? ""} ${signOff}` : `If they are right: ${brief.creditHow ?? ""} ${signOff}`,
        recurring ? `It repeats: ${recurring}` : "",
        carriedFrom ? `The ticket names ${carriedFrom}. This invoice is held because it is a later one for the same amount.` : "",
        "",
        ...(brief.to_check?.length ? ["Check before deciding:", ...brief.to_check.map((c) => `- ${c}`), ""] : []),
        `Decide here: ${appUrl}/disputes?invoice=${s.invoice_id}`,
        `A decision is due within ${settings.dispute_clock_days} working days.`,
      ]
        .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
        .join("\n");

      const item: DisputeItem = {
        invoice_id: s.invoice_id,
        customer: String(d.customer_name ?? ""),
        amount: money(amount),
        amountNumber: amount,
        due: shortDate(String(d.due_date ?? "")),
        late: status === "corrected" ? "Corrected" : status === "stands" ? "Back in the schedule" : dayCount(s.days_past_due),
        owner,
        holder: status === "to_approve" ? "VP Finance" : status === "to_reissue" ? "AR Specialist" : status === "to_decide" ? owner : "Closed",
        top: s.top_account,
        status,
        claim: CLAIM[brief.basis ?? "other"] ?? "Other",
        position,
        asks: ASKS[brief.asks_for ?? "other"] ?? "",
        quote,
        quoteSource: `${ids[0] ?? ""}, ${day(first?.created_at)}`,
        conflicts: brief.record_conflicts ?? [],
        toCheck: brief.to_check ?? [],
        arithmetic,
        matches: a ? a.matches : null,
        matchLine,
        credit,
        creditText: credit !== null ? money(credit) : "",
        correctedText: brief.corrected !== null && brief.corrected !== undefined ? money(brief.corrected) : "",
        creditHow: brief.creditHow ?? "The brief has not been written yet. Press Refresh on the overview.",
        recurring,
        carriedFrom,
        signOff,
        limit: settings.credit_approval_limit,
        clock,
        clockLate,
        sent: Boolean(row?.sent_to_owner_at),
        outcome,
        briefText,
        history: (ticketsByCustomer.get(s.customer_id) ?? []).map((t) => ({
          ticket_id: String(t.ticket_id),
          opened: day(t.created_at),
          subject: String(t.subject ?? ""),
          from: String(t.requester_name ?? ""),
          status: String(t.status ?? ""),
          replied: t.first_response_at ? day(t.first_response_at) : "No reply recorded",
          read: readLabel(reads.get(String(t.ticket_id))),
          body: String(t.body ?? ""),
          flagged: ids.includes(String(t.ticket_id)),
        })),
      };
      return { item, ticketAge: ticketAge ?? 0, sent: Boolean(row?.sent_to_owner_at) };
    })
    .sort((x, y) => y.item.amountNumber - x.item.amountNumber);

  // Who is sitting on one: every open dispute, grouped by whoever has to act next.
  const openItems = items.filter((x) => !["corrected", "stands"].includes(x.item.status));
  const holders = new Map<string, { count: number; held: number; oldest: number; late: number; unsent: number; step: string }>();
  for (const x of openItems) {
    const h = holders.get(x.item.holder) ?? { count: 0, held: 0, oldest: 0, late: 0, unsent: 0, step: "" };
    h.count += 1;
    h.held += x.item.amountNumber;
    h.oldest = Math.max(h.oldest, x.ticketAge);
    if (x.item.clockLate) h.late += 1;
    if (x.item.status === "to_decide" && !x.sent) h.unsent += 1;
    h.step = x.item.status === "to_approve" ? "Approve the credit" : x.item.status === "to_reissue" ? "Issue the corrected invoice" : "Decide";
    holders.set(x.item.holder, h);
  }
  const holderRows = [...holders.entries()].sort((a, b) => b[1].held - a[1].held);

  // How quickly each account manager has decided so far: from the brief being sent (or written) to the decision.
  const decidedBy = new Map<string, number[]>();
  for (const x of items) {
    const row = rowById.get(x.item.invoice_id);
    if (!row?.decided_at) continue;
    const from = Date.parse(row.sent_to_owner_at ?? row.created_at);
    const days = Math.max(0, (Date.parse(row.decided_at) - from) / 86_400_000);
    decidedBy.set(x.item.owner, [...(decidedBy.get(x.item.owner) ?? []), days]);
  }
  const pickUp = (name: string) => {
    const list = [...(decidedBy.get(name) ?? [])].sort((a, b) => a - b);
    if (list.length === 0) return { decided: 0, median: "None yet" };
    const mid = list[Math.floor(list.length / 2)];
    return { decided: list.length, median: mid < 1 ? "Same day" : `${Math.round(mid)} days` };
  };

  const { data: logRows, error: logErr } = await db().from("time_log").select("day,replies_minutes,chasing_minutes").order("day", { ascending: false }).limit(10);
  if (logErr) throw new Error(logErr.message);
  const logDays = (logRows ?? []).map((l) => ({ day: String(l.day), label: shortDate(String(l.day)), replies: Number(l.replies_minutes), chasing: Number(l.chasing_minutes) }));
  const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

  const heldTotal = openItems.reduce((a, x) => a + x.item.amountNumber, 0);
  const creditKnown = openItems.filter((x) => x.item.credit !== null);
  const creditTotal = creditKnown.reduce((a, x) => a + (x.item.credit ?? 0), 0);
  const collectable = creditKnown.reduce((a, x) => a + x.item.amountNumber - (x.item.credit ?? 0), 0);
  const resolved = items.length - openItems.length;
  const email = emailStatus(settings.email_mode);
  const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
  const td = "px-3 py-2";

  return (
    <Shell run={run} current="disputes">
      <h1 className="text-xl font-semibold tracking-tight">Disputes</h1>
      <p className="text-[13px] text-muted">
        Each disputed invoice gets a brief, an owner and a {settings.dispute_clock_days}-day clock. Decide, approve if the credit is large, reissue, and it goes back into the reminder schedule.
      </p>
      <section aria-label="Key figures" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Open disputes" value={String(openItems.length)} note={`${usd(heldTotal)} held from chasing`} />
        <Tile label="Credit if every customer is right" value={usd(creditTotal)} note={`Worked out for ${creditKnown.length} of ${openItems.length}; the rest need invoice lines`} />
        <Tile label="Collectable after those credits" value={usd(collectable)} note={`On the ${creditKnown.length} with a worked-out credit`} />
        <Tile label="Resolved" value={String(resolved)} note={`${rows.filter((r) => r.status === "corrected").length} corrected, ${rows.filter((r) => r.status === "stands").length} stand`} />
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-[15px] font-semibold">Who is sitting on one</h2>
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface text-[13px]">
          <table className="w-full">
            <thead>
              <tr className="border-b border-rule">
                <th className={th}>With</th>
                <th className={th}>Next step</th>
                <th className={`${th} text-right`}>Disputes</th>
                <th className={`${th} text-right`}>Held</th>
                <th className={`${th} text-right`}>Oldest ticket</th>
                <th className={`${th} text-right`}>Brief not sent</th>
                <th className={`${th} text-right`}>Past the {settings.dispute_clock_days}-day clock</th>
                <th className={`${th} text-right`}>Decided so far</th>
                <th className={`${th} text-right`}>Typical time to decide</th>
              </tr>
            </thead>
            <tbody>
              {holderRows.length === 0 && (
                <tr>
                  <td colSpan={9} className={`${td} text-muted`}>
                    Nobody is holding a dispute.
                  </td>
                </tr>
              )}
              {holderRows.map(([name, h]) => (
                <tr key={name} className="border-b border-rule/70 last:border-b-0">
                  <td className={`${td} font-medium`}>{name}</td>
                  <td className={td}>{h.step}</td>
                  <td className={`${td} text-right`}>{h.count}</td>
                  <td className={`${td} text-right font-medium`}>{usd(h.held)}</td>
                  <td className={`${td} text-right`}>{h.oldest} days</td>
                  <td className={`${td} text-right`}>{h.unsent}</td>
                  <td className={`${td} text-right ${h.late ? "font-medium text-card" : ""}`}>{h.late}</td>
                  <td className={`${td} text-right`}>{pickUp(name).decided}</td>
                  <td className={`${td} text-right`}>{pickUp(name).median}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          The clock starts when the brief is sent to the owner. Ticket age is counted to the books date, {shortDate(settings.as_of)}.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-[15px] font-semibold">Time on replies and chasing</h2>
        <TimeLog today={todayIso} days={logDays} assumed={settings.reply_minutes_assumed} />
        <p className="mt-1.5 text-[12px] text-muted">
          The tool cannot see the ar@ inbox yet, so this is entered by hand once a day. With the table above it shows in the first week whether disputes are being picked up.
        </p>
      </section>

      <div className="mt-6">
        <DisputeList
          items={items.map((x) => x.item)}
          openId={invoice ?? null}
          canSend={email.ready}
          sendNote={
            email.live
              ? "Staff email addresses are not in the data room, so the address is built from the name."
              : "Test mode: the brief goes to the test inbox. Staff email addresses are not in the data room, so the address is built from the name."
          }
        />
      </div>
    </Shell>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-rule bg-surface px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[12px] text-muted">{note}</p>
    </div>
  );
}
