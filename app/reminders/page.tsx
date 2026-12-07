import Link from "next/link";
import { Tile } from "@/components/Tile";
import { DunningPanel, type DunningStage } from "@/components/DunningPanel";
import { ReminderList, type ReminderItem } from "@/components/ReminderList";
import { emailStatus } from "@/lib/email";
import { CARD_TEMPLATES, cardTemplate, isCardStage, TEMPLATES, type ReminderStage } from "@/lib/templates";
import { CardNoticePanel } from "@/components/CardNoticePanel";
import { Shell } from "@/components/Shell";
import { db } from "@/lib/db";
import { dayCount, pct, shortDate, usd } from "@/lib/format";
import { getLatestRun, getStates, getTicketsForCustomers } from "@/lib/read";
import { classify, dueDrafts, getReminderRows, stageReadiness } from "@/lib/reminders";
import { getSettings } from "@/lib/run";
import type { TicketRead } from "@/lib/types";

export const dynamic = "force-dynamic";

type D = Record<string, unknown>;

const STAGE_LABEL: Record<string, string> = {
  courtesy: "Courtesy note",
  "7-day": "First, 7 days",
  "21-day": "Second, 21 days",
  "45-day": "Final, 45 days",
  card: "Failed-card notice",
  "card-last": "Failed-card notice, last",
};

function readLabel(r: TicketRead | undefined): string {
  if (!r) return "not read";
  const parts: string[] = [];
  if (r.is_dispute) parts.push(`disputes ${r.invoice_ref ?? "a bill"}`);
  if (r.hold_flags?.length) parts.push(r.hold_flags.join(", "));
  if (r.is_complaint && parts.length === 0) parts.push("complaint");
  return parts.length ? parts.join("; ") : "nothing for finance";
}

export default async function RemindersPage(props: { searchParams: Promise<{ invoice?: string; show?: string }> }) {
  const { invoice, show } = await props.searchParams;
  const run = await getLatestRun();
  if (!run) {
    return (
      <Shell run={null} current="reminders">
        <h1 className="text-xl font-semibold tracking-tight">Reminders to send</h1>
        <p className="mt-2 text-[13px] text-muted">Load the data room from the overview first.</p>
      </Shell>
    );
  }
  const [settings, states, rows] = await Promise.all([getSettings(), getStates(), getReminderRows()]);
  const due = classify(dueDrafts(states, settings), rows, settings);
  const historyLoaded = Boolean(settings.reminder_history_through);
  const cardApproved = settings.card_notice_approved === "yes";

  const customerIds = [...new Set(due.map((d) => d.state.customer_id))];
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
  const stamp = (v: unknown) => String(v ?? "").replace("T", " ");
  const day = (v: unknown) => shortDate(stamp(v).slice(0, 10));

  const items: ReminderItem[] = due
    .map(({ state, draft, status, row, last, notBefore }) => {
      const d = state.detail as D;
      const stale = ((d.stale_contacts as D[] | undefined) ?? []).map((c) => String(c.name));
      const amount = Number(d.amount ?? 0);
      const item: ReminderItem = {
        invoice_id: state.invoice_id,
        customer: String(d.customer_name ?? ""),
        amount: usd(amount),
        amountText: draft.amount_text,
        due: shortDate(String(d.due_date ?? "")),
        late: dayCount(state.days_past_due),
        stage: STAGE_LABEL[draft.stage] ?? draft.stage,
        template: draft.template,
        reason: state.grp === "needs_person" ? state.reason : null,
        to_name: draft.to_name,
        to_email: draft.to_email,
        left: stale.length ? stale.join(", ") : null,
        why: state.reason,
        account: [
          { label: "Invoice", value: state.invoice_id },
          { label: "Amount", value: draft.amount_text },
          { label: "Issued", value: shortDate(String(d.issue_date ?? "")) },
          { label: "Due", value: shortDate(String(d.due_date ?? "")) },
          { label: "Status", value: dayCount(state.days_past_due) },
          { label: "Invoice type", value: String(d.invoice_type ?? "") },
          { label: "Ledger status", value: String(d.invoice_status ?? "") },
          { label: "Pays by", value: String(d.payment_method ?? "") },
          { label: "Group", value: state.grp === "needs_person" ? "Needs a person" : state.grp === "failed_card" ? "Failed card" : "Clear to chase" },
          { label: "Reminder due", value: STAGE_LABEL[draft.stage] ?? draft.stage },
          {
            label: "Earlier reminders",
            value: last
              ? `${STAGE_LABEL[last.stage] ?? last.stage}, ${shortDate(last.sent_at.slice(0, 10))}${last.delivery === "before_tool" ? " (before the tool)" : ""}`
              : historyLoaded
                ? "None on record"
                : "Not loaded: check the ar@ sent folder",
          },
          { label: "Owner", value: state.owner },
          { label: "Plan", value: String(d.plan ?? "") },
          { label: "ARR", value: d.arr === null || d.arr === undefined ? "" : usd(Number(d.arr)) },
          { label: "Top account", value: state.top_account ? "Yes" : "No" },
          { label: "Account manager", value: String(d.account_manager ?? "") },
          { label: "Billing contact", value: draft.to_name ? `${draft.to_name} <${draft.to_email}>` : "None current" },
          { label: "Contacts who left", value: stale.length ? stale.join(", ") : "None" },
        ].filter((a) => a.value),
        subject: row?.subject ?? draft.subject,
        body: row?.body ?? draft.body,
        caution: draft.caution,
        placeholderLink: settings.payment_link_base,
        status: status === "to_send" && isCardStage(draft.stage) && !cardApproved ? "awaiting" : status,
        waitingNote:
          status === "to_send" && isCardStage(draft.stage) && !cardApproved
            ? "Wording not yet approved by the VP Finance"
            : status === "waiting" && last && notBefore
              ? `Last reminder ${shortDate(last.sent_at.slice(0, 10))}. Not before ${shortDate(notBefore)}`
              : null,
        historyWarning: historyLoaded ? null : "No record of reminders sent before the tool has been loaded. Check the ar@ sent folder before sending this.",
        doneAt: row ? shortDate(row.sent_at.slice(0, 10)) : null,
        edited: row?.edited ?? false,
        auto: state.grp === "clear_to_chase" && state.detail.auto_send === true && !state.top_account && Boolean(draft.to_email) && !draft.caution,
        how: row
          ? row.delivery === "tool_test"
            ? `Tool, test inbox${row.automatic ? ", automatic" : ""}`
            : row.delivery === "tool"
              ? `Tool${row.automatic ? ", automatic" : ""}`
              : row.delivery === "before_tool"
                ? "Before the tool"
                : "Own mail"
          : null,
        tickets: (ticketsByCustomer.get(state.customer_id) ?? []).slice(0, 8).map((t) => ({
          ticket_id: String(t.ticket_id),
          opened: day(t.created_at),
          subject: String(t.subject ?? ""),
          status: String(t.status ?? ""),
          replied: t.first_response_at ? day(t.first_response_at) : "No reply recorded",
          read: readLabel(reads.get(String(t.ticket_id))),
        })),
      };
      return { item, amount, late: state.days_past_due };
    })
    // Overdue first, largest first; then the courtesy notes.
    .sort((a, b) => Number(b.late > 0) - Number(a.late > 0) || b.amount - a.amount)
    .map(({ item }) => item);

  const cardDue = due.filter((d) => d.status === "to_send" && isCardStage(d.draft.stage));
  const cardDueAmount = cardDue.reduce((a, d) => a + Number((d.state.detail as D).amount ?? 0), 0);
  const toSend = due.filter((d) => d.status === "to_send" && (cardApproved || !isCardStage(d.draft.stage)));
  const toSendAmount = toSend.reduce((a, d) => a + Number((d.state.detail as D).amount ?? 0), 0);
  const sent = rows.filter((r) => r.status === "sent" && r.delivery !== "before_tool");
  const edited = sent.filter((r) => r.edited).length;

  const email = emailStatus(settings.email_mode);
  const maskedInbox = email.testInbox ? email.testInbox.replace(/^(.).*(@.*)$/, "$1…$2") : null;
  const WHEN: Record<ReminderStage, string> = {
    courtesy: `${-settings.stage_days.courtesy} days before due`,
    "7-day": `${settings.stage_days.first} days past due`,
    "21-day": `${settings.stage_days.second} days past due`,
    "45-day": `${settings.stage_days.final} days past due`,
  };
  const feedIsFresh = run.feed_date !== null && run.feed_date >= run.as_of;
  const stages: DunningStage[] = (Object.keys(TEMPLATES) as ReminderStage[]).map((key) => {
    const r = stageReadiness(key, rows, settings, { spotMisses: run.summary.review?.passMissed ?? 0, historyLoaded, feedFresh: feedIsFresh });
    return {
    reviewed: r.reviewed,
    edited: r.editRate === null ? "No data" : `${Math.round(r.editRate)}%`,
    ready: r.ready,
    unmet: r.unmet,
    key,
    label: { courtesy: "Courtesy note", "7-day": "First reminder", "21-day": "Second reminder", "45-day": "Final notice" }[key],
    when: WHEN[key],
    template: TEMPLATES[key].name,
    due: toSend.filter((d) => d.draft.stage === key).length,
    canAuto: key === "courtesy" || key === "7-day",
    auto: settings.auto_send_stages.includes(key),
    locked: key === "21-day" ? "offers to split payments" : key === "45-day" ? "threatens suspension" : null,
    };
  });
  const queued = items.filter((i) => i.auto && i.status === "to_send").length;
  const feedFresh = run.feed_date !== null && run.feed_date >= run.as_of;
  const unplaced = run.summary.unplaced?.count ?? 0;
  const blocked = !email.ready
    ? "Connect an email service first."
    : !feedFresh
      ? "Held: the bank file is not up to date."
      : run.summary.reader?.stale
        ? "Held: tickets are waiting to be re-read. Refresh first."
        : unplaced > 0
          ? `Held: ${unplaced} receipt${unplaced === 1 ? "" : "s"} cannot be placed with any customer. Apply or rule out each one under Receipts to apply.`
          : !historyLoaded
            ? "Held: no record of reminders sent before the tool has been loaded. Add the tracker file under Source data."
            : null;

  return (
    <Shell run={run} current="reminders">
      <h1 className="text-xl font-semibold tracking-tight">Reminders to send</h1>
      <p className="text-[13px] text-muted">
        Each reminder is Ledgerline&apos;s own template, filled in. Edit it here, then send it from the tool or from your own mail. Failed-card notices use wording the VP
        Finance edits and approves first.
      </p>
      {unplaced > 0 && (
        <p role="alert" className="mt-4 rounded-md border border-hold/50 bg-hold/10 px-4 py-3 text-[13px]">
          <span className="font-semibold">
            {unplaced} receipt{unplaced === 1 ? "" : "s"} ({usd(run.summary.unplaced?.amount ?? 0)}) cannot be placed with any customer.
          </span>{" "}
          Someone on this list may already have paid. Place {unplaced === 1 ? "it" : "them"} under{" "}
          <Link href="/group/cash_to_apply" className="text-accent hover:underline">
            Receipts to apply
          </Link>{" "}
          before sending. Nothing sends on its own until then.
        </p>
      )}
      <section aria-label="Key figures" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="To send" value={String(toSend.length)} note={`${usd(toSendAmount)} across these invoices`} />
        <Tile label="Sent" value={String(sent.length)} note={`${sent.filter((r) => r.automatic).length} automatic, ${rows.filter((r) => r.status === "skipped").length} not sent${
            rows.some((r) => r.delivery === "before_tool") ? `, ${rows.filter((r) => r.delivery === "before_tool").length} on record from before the tool` : ""
          }`} />
        <Tile label="Edited before sending" value={sent.length ? pct(edited, sent.length) : "No data"} note="Low for two weeks: courtesy and first can send unreviewed" />
        <Tile
          label="Sending without review"
          value={settings.auto_send_stages.length ? `${settings.auto_send_stages.length} of 4 stages` : "Off"}
          note={settings.auto_send_stages.length ? `${queued} queued for the automatic batch` : "Every reminder is read by a person"}
        />
      </section>
      <div className="mt-6">
        <DunningPanel stages={stages} email={{ connected: email.connected, live: email.live, inbox: maskedInbox }} queued={queued} blocked={blocked} waitHours={settings.auto_send_wait_hours} />
      </div>
      <div className="mt-6">
        <CardNoticePanel
          approved={cardApproved}
          due={cardDue.length}
          dueAmount={usd(cardDueAmount)}
          writtenOff={
            run.summary.writeoffs
              ? `Written off unpaid in the last full year: ${usd(run.summary.writeoffs.lastYear.amount)} on ${run.summary.writeoffs.lastYear.invoices} card invoices`
              : null
          }
          wording={(["card", "card-last"] as const).map((stage) => {
            const t = cardTemplate(stage, settings);
            return {
              stage,
              name: stage === "card" ? "First notice" : "Second and last notice",
              when:
                stage === "card"
                  ? `From ${settings.card_notice_after_days} days after the charge fails`
                  : `In the last ${settings.writeoff_warning_days} days before write-off at ${settings.writeoff_days} days`,
              subject: t.subject,
              body: t.body,
              edited: t.edited,
              draftSubject: CARD_TEMPLATES[stage].subject,
              draftBody: CARD_TEMPLATES[stage].body,
            };
          })}
        />
      </div>
      <div className="mt-6">
        <ReminderList
          key={show ?? "all"}
          items={items}
          openId={invoice ?? null}
          initialTab={show === "cards" && items.some((i) => i.status === "awaiting") ? "awaiting" : undefined} canSend={email.ready} sendLabel={email.live ? "Send" : "Send to the test inbox"} />
      </div>
    </Shell>
  );
}
