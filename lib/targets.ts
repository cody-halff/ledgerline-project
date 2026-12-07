import { db } from "./db";
import { clockDeadline, getDisputeRows, type DisputeRow } from "./disputes";
import { usd } from "./format";
import { getLatestRun, getStates, type LatestRun } from "./read";
import { getReminderRows, type ReminderRow } from "./reminders";
import { getSettings } from "./run";
import type { InvoiceState, Settings } from "./types";

/**
 * The COO's targets and conditions, each set against what the tool can show today.
 * Used by the Targets page and by the weekly note, so the two never disagree.
 */

/** The COO's own breakdown of the AR Specialist's 16 hours a week on collections: 5, 4, and 6 to 7 (the top of her range is used). */
export const HOURS_TODAY = { finding: 5, writing: 4, replies: 7 };

/** Minutes a person spends on one item with the tool. Estimates: each is replaced by the measured figure as it is logged. */
export const MINUTES = {
  dailyLook: 5, // a day, looking at the overview and the to-do lists
  readDraft: 1.5, // reading one template reminder before it goes
  readCareful: 3, // a second or final reminder, or one to a top account
  cardNotice: 2,
  applyReceipt: 0.5, // confirming a receipt the tool matched outright
  pickReceipt: 3, // choosing between invoices
  readerCheck: 3, // confirming or overruling one AI hold
  disputeAdmin: 10, // sending the brief and issuing the corrected invoice
};

export type HoursRow = { task: string; today: number; review: number; steady: number; basis: string };
export type ScoreRow = { target: string; now: string; status: "Met" | "On track" | "Estimate" | "Watch" | "Judged later" | "Off track"; detail: string; href?: string };
export type PathRow = { piece: string; overdue: number; invoices: number; clears: string; who: string };
export type HolderRow = { who: string; step: string; count: number; held: number; late: number; unsent: number };

export type Targets = {
  asOf: string;
  hours: { rows: HoursRow[]; today: number; review: number; steady: number; goneReview: number; goneSteady: number; logged: { days: number; minutes: number } | null };
  overdue: { now: number; sameMonthLastYear: number | null; baseline: number | null; baselineMonth: string | null; target: number | null; path: PathRow[] };
  score: ScoreRow[];
  holders: HolderRow[];
  cards: { lastYear: { invoices: number; amount: number } | null; yearBefore: { invoices: number; amount: number } | null; open: number; openAmount: number; approved: boolean };
  week: { remindersSent: number; automatic: number; edited: number; skipped: number; personOnly: number; alertAt: number };
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const perWeek = (n: number, noun: string) => `${round1(n)} ${noun}${round1(n) === 1 ? "" : "s"}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (iso: string) => `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

/** Pure: everything on the Targets page from what has already been read. */
export function buildTargets(input: {
  run: LatestRun;
  settings: Settings;
  states: InvoiceState[];
  reminders: ReminderRow[];
  disputes: DisputeRow[];
  timeLog: { replies: number; chasing: number }[];
  weeksOfTickets: number;
  now?: number;
}): Targets {
  const { run, settings, states, reminders, disputes, timeLog, weeksOfTickets } = input;
  const now = input.now ?? Date.now();
  const s = run.summary;
  const v = s.volumes ?? { courtesy: 0, first: 0, second: 0, final: 0, personOnly: 0, cardFailures: 0, receipts: 0 };
  const g = s.groups;

  // ---- Hours. Volumes are the last 12 months of the ledger; minutes per item are stated estimates.
  const allReminders = v.courtesy + v.first + v.second + v.final;
  const weeks = Math.max(weeksOfTickets, 1);
  const checksPerWeek = ((s.review?.toReview ?? 0) + (s.review?.confirmed ?? 0) + (s.review?.rejected ?? 0)) / weeks;
  const disputesPerWeek = disputes.length / weeks;
  const hrs = (minutes: number) => round1(minutes / 60);
  const finding = MINUTES.dailyLook * 5 + checksPerWeek * MINUTES.readerCheck + v.receipts * MINUTES.applyReceipt + v.receipts * 0.026 * MINUTES.pickReceipt;
  const reviewWriting = allReminders * MINUTES.readDraft + v.cardFailures * MINUTES.cardNotice;
  const steadyWriting = v.personOnly * MINUTES.readCareful + v.cardFailures * MINUTES.cardNotice;
  const loggedDays = timeLog.length;
  const loggedMinutes = loggedDays ? Math.round(timeLog.reduce((a, d) => a + d.replies + d.chasing, 0) / loggedDays) : null;
  const replyMinutes = loggedMinutes ?? settings.reply_minutes_assumed;
  const replies = replyMinutes * 5 + disputesPerWeek * MINUTES.disputeAdmin;
  const rows: HoursRow[] = [
    {
      task: "Working out who to chase",
      today: HOURS_TODAY.finding,
      review: hrs(finding),
      steady: hrs(finding),
      basis: `The sort does it. Left for a person: ${MINUTES.dailyLook} minutes a day on the lists, ${round1(checksPerWeek)} AI holds a week to check, ${v.receipts} receipts a week to confirm.`,
    },
    {
      task: "Writing and sending reminders",
      today: HOURS_TODAY.writing,
      review: hrs(reviewWriting),
      steady: hrs(steadyWriting),
      basis: `Up to ${round1(allReminders)} reminders a week, read at ${MINUTES.readDraft} minutes each while everything is reviewed. Afterwards only the ${v.personOnly} a week a person must send, at ${MINUTES.readCareful} minutes, and ${v.cardFailures} card notices.`,
    },
    {
      task: "Replies, disputes, calls and notes",
      today: HOURS_TODAY.replies,
      review: hrs(replies),
      steady: hrs(replies),
      basis: loggedDays
        ? `Logged: ${loggedMinutes} minutes a day over ${loggedDays} day${loggedDays === 1 ? "" : "s"}. Plus ${perWeek(disputesPerWeek, "dispute")} a week at ${MINUTES.disputeAdmin} minutes each to send the brief and reissue.`
        : `Assumed: ${settings.reply_minutes_assumed} minutes a day, not yet logged. It holds only if account managers decide disputes inside the clock. Plus ${perWeek(disputesPerWeek, "dispute")} a week at ${MINUTES.disputeAdmin} minutes each.`,
    },
  ];
  const today = HOURS_TODAY.finding + HOURS_TODAY.writing + HOURS_TODAY.replies;
  const review = round1(rows.reduce((a, r) => a + r.review, 0));
  const steady = round1(rows.reduce((a, r) => a + r.steady, 0));
  const gone = (h: number) => Math.round((1 - h / today) * 100);

  // ---- Overdue: where it sits and what clears each piece.
  const history = s.history ?? [];
  const baselinePoint = history.length >= 13 ? history[history.length - 7] : null;
  const target = baselinePoint ? Math.round((baselinePoint.overdue * 2) / 3) : null;
  const path: PathRow[] = [
    { piece: "Already paid, cash not applied", overdue: g.cash_to_apply.overdueAmount, invoices: g.cash_to_apply.overdueCount, clears: "The day the receipt is applied", who: "AR Specialist" },
    { piece: "Disputed", overdue: g.disputed.overdueAmount, invoices: g.disputed.overdueCount, clears: "When the account manager decides and a corrected invoice goes out", who: "Account managers" },
    { piece: "Clear to chase", overdue: g.clear_to_chase.overdueAmount, invoices: g.clear_to_chase.overdueCount, clears: "Reminders on schedule, none skipped in busy weeks", who: "Tool, then AR Specialist" },
    { piece: "Needs a person", overdue: g.needs_person.overdueAmount, invoices: g.needs_person.overdueCount, clears: "A person sends the reminder or calls", who: "AR Specialist" },
    { piece: "Failed card", overdue: g.failed_card.overdueAmount, invoices: g.failed_card.overdueCount, clears: "Card notice before the 150-day write-off", who: "AR Specialist" },
    { piece: "On hold", overdue: g.on_hold.overdueAmount, invoices: g.on_hold.overdueCount, clears: "When the escalation is closed", who: "Head of Support" },
  ];

  // ---- Disputes: who has to act next.
  const byId = new Map(disputes.map((d) => [d.invoice_id, d]));
  const holders = new Map<string, HolderRow>();
  for (const st of states.filter((x) => x.grp === "disputed")) {
    const d = byId.get(st.invoice_id);
    const status = d?.status ?? "to_decide";
    const who = status === "to_approve" ? "VP Finance" : status === "to_reissue" ? "AR Specialist" : String(st.detail.account_manager ?? "Account manager");
    const h = holders.get(who) ?? { who, step: "", count: 0, held: 0, late: 0, unsent: 0 };
    h.count += 1;
    h.held += Number(st.detail.amount ?? 0);
    if (status === "to_decide") {
      if (!d?.sent_to_owner_at) h.unsent += 1;
      else if (clockDeadline(d.sent_to_owner_at, settings.dispute_clock_days).getTime() < now) h.late += 1;
    }
    h.step = status === "to_approve" ? "Approve the credit" : status === "to_reissue" ? "Issue the corrected invoice" : "Decide";
    holders.set(who, h);
  }
  const holderRows = [...holders.values()].sort((a, b) => b.held - a.held);
  const pastClock = holderRows.reduce((a, h) => a + h.late, 0);
  const unsent = holderRows.reduce((a, h) => a + h.unsent, 0);

  // ---- The last seven days of sending.
  const weekAgo = now - 7 * 86_400_000;
  const recent = reminders.filter((r) => r.delivery !== "before_tool" && Date.parse(r.sent_at) >= weekAgo);
  const sent = recent.filter((r) => r.status === "sent");
  const allSent = reminders.filter((r) => r.status === "sent" && r.delivery !== "before_tool");
  const topInvoices = new Set(states.filter((x) => x.top_account).map((x) => x.invoice_id));
  const autoToTop = allSent.filter((r) => r.automatic && topInvoices.has(r.invoice_id)).length;
  const autoFinal = allSent.filter((r) => r.automatic && (r.stage === "21-day" || r.stage === "45-day" || r.stage.startsWith("card"))).length;
  const stoppedForMiss = reminders.filter((r) => r.status === "skipped" && (r.skip_reason === "already_paid" || r.skip_reason === "dispute_or_complaint")).length;
  const personOnly = s.personOnly?.thisWeek ?? 0;
  const alertAt = s.personOnly?.alertAt ?? settings.person_only_alert_per_week;
  const held = g.cash_to_apply.count + g.disputed.count + g.on_hold.count;

  const score: ScoreRow[] = [
    {
      target: "AR Specialist's collections time down 70%: 16 hours a week to under 5",
      now: `${steady} hours a week (${gone(steady)}% gone). ${review} while every reminder is reviewed`,
      status: loggedDays ? (steady <= 4.8 ? "On track" : "Off track") : "Estimate",
      detail: loggedDays ? "Reply time is from the time log." : "An estimate until reply time is logged. The table below shows what it is built from.",
    },
    {
      target: "Overdue down a third within two quarters",
      now: baselinePoint && target ? `${usd(s.overdueAmount)} today. Judged in ${monthLabel(nextYear(baselinePoint.month))} against ${usd(baselinePoint.overdue)}: ${usd(target)} or less` : usd(s.overdueAmount),
      status: "Judged later",
      detail: "Overdue peaks every autumn and falls by spring with no tool, so the fair test is the same month a year on.",
    },
    {
      target: "Nothing to anyone who has paid, has a live dispute or an open complaint",
      now: `${held} invoices held today. ${stoppedForMiss} reminders stopped by a person because the tool missed a payment or dispute`,
      status: stoppedForMiss === 0 ? "Met" : "Off track",
      detail: "Replayed on 12 months of receipts: reading QuickBooks status alone would have chased 120 customers who had paid; with the payment check, 0.",
      href: "/wrong",
    },
    {
      target: "The AR Specialist sees why each reminder is due and can stop it",
      now: `Every reminder shows its reason. ${reminders.filter((r) => r.status === "skipped").length} stopped so far`,
      status: "Met",
      detail: "An automatic reminder waits a day in the queue first.",
      href: "/reminders",
    },
    {
      target: "Top-50 accounts and anything that reads like a threat go through a person",
      now: `${autoToTop} sent to a top account unread. ${autoFinal} second, final or card notices sent automatically`,
      status: autoToTop + autoFinal === 0 ? "Met" : "Off track",
      detail: "Enforced in code: only the courtesy note and first reminder can ever be automatic, never to a top account.",
    },
    {
      target: `Account managers decide disputes within ${settings.dispute_clock_days} working days`,
      now: `${pastClock} past the clock. ${unsent} briefs not sent yet, so their clock has not started`,
      status: pastClock > 0 ? "Off track" : unsent > 0 ? "Watch" : "On track",
      detail: "Who is sitting on one is in the table below.",
      href: "/disputes",
    },
    {
      target: `Reminders only a person may send stay well under ${alertAt} a week`,
      now: `${personOnly} in the last 7 days. Up to ${v.personOnly} a week on the last 12 months of the ledger, before holds`,
      status: personOnly >= alertAt ? "Off track" : v.personOnly >= alertAt * 0.7 ? "Watch" : "On track",
      detail: "Second and final reminders and anything to a top account. The ledger figure counts every invoice unpaid at that stage; disputes and paid invoices are held, so the real figure is lower.",
    },
  ];

  return {
    asOf: run.as_of,
    hours: { rows, today, review, steady, goneReview: gone(review), goneSteady: gone(steady), logged: loggedDays && loggedMinutes !== null ? { days: loggedDays, minutes: loggedMinutes } : null },
    overdue: {
      now: s.overdueAmount,
      sameMonthLastYear: history.length >= 13 ? history[0].overdue : null,
      baseline: baselinePoint?.overdue ?? null,
      baselineMonth: baselinePoint ? monthLabel(baselinePoint.month) : null,
      target,
      path,
    },
    score,
    holders: holderRows,
    cards: {
      lastYear: s.writeoffs?.lastYear ?? null,
      yearBefore: s.writeoffs?.yearBefore ?? null,
      open: g.failed_card.count,
      openAmount: g.failed_card.amount,
      approved: settings.card_notice_approved === "yes",
    },
    week: { remindersSent: sent.length, automatic: sent.filter((r) => r.automatic).length, edited: sent.filter((r) => r.edited).length, skipped: recent.filter((r) => r.status === "skipped").length, personOnly, alertAt },
  };
}

function nextYear(iso: string) {
  return `${+iso.slice(0, 4) + 1}${iso.slice(4)}`;
}

/** Reads what the Targets page needs and builds it. Null until the first run. */
export async function loadTargets(): Promise<Targets | null> {
  const run = await getLatestRun();
  if (!run) return null;
  const supa = db();
  const [settings, states, reminders, disputes, log, firstTicket] = await Promise.all([
    getSettings(),
    getStates(),
    getReminderRows(),
    getDisputeRows(),
    supa.from("time_log").select("replies_minutes,chasing_minutes").order("day", { ascending: false }).limit(10),
    supa.from("tickets").select("created_at").order("created_at", { ascending: true }).limit(1),
  ]);
  if (log.error) throw new Error(log.error.message);
  const first = (firstTicket.data?.[0]?.created_at as string | undefined)?.slice(0, 10);
  const weeksOfTickets = first ? (Date.parse(`${run.as_of}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * 86_400_000) : 1;
  return buildTargets({
    run,
    settings,
    states,
    reminders,
    disputes,
    timeLog: (log.data ?? []).map((l) => ({ replies: Number(l.replies_minutes), chasing: Number(l.chasing_minutes) })),
    weeksOfTickets,
  });
}

/** The weekly note for the COO, as plain text. Short lines, so it reads in any mail program. */
export function weeklyNote(t: Targets, appUrl: string): { subject: string; body: string } {
  const pad = (label: string, value: string) => `${label}: ${value}`;
  const lines: string[] = [
    "Maya,",
    "",
    "Collections desk, week to today. Books date in the tool: " + t.asOf + ".",
    "",
    "AGAINST YOUR TARGETS",
    ...t.score.map((r) => `- [${r.status}] ${r.target}\n  ${r.now}`),
    "",
    "WHO IS SITTING ON A DISPUTE",
    ...(t.holders.length
      ? t.holders.map((h) => `- ${h.who}: ${h.count} (${usd(h.held)}), next step ${h.step.toLowerCase()}. Past the clock ${h.late}, brief not sent ${h.unsent}`)
      : ["- Nobody."]),
    "",
    "THE LAST 7 DAYS",
    pad("- Reminders sent", `${t.week.remindersSent} (${t.week.automatic} automatic, ${t.week.edited} edited first)`),
    pad("- Stopped by a person", String(t.week.skipped)),
    pad("- Only a person could send", `${t.week.personOnly} (you asked to hear if this nears ${t.week.alertAt})`),
    "",
    "OVERDUE",
    pad("- Today", usd(t.overdue.now)),
    ...(t.overdue.target && t.overdue.baselineMonth ? [pad("- Target", `${usd(t.overdue.target)} or less, a third below ${t.overdue.baselineMonth}`)] : []),
    ...t.overdue.path.filter((p) => p.overdue > 0).map((p) => `- ${p.piece}: ${usd(p.overdue)} on ${p.invoices} invoice${p.invoices === 1 ? "" : "s"}. Clears: ${p.clears.toLowerCase()}`),
    "",
    "AR SPECIALIST'S TIME",
    pad("- Before the tool", `${t.hours.today} hours a week`),
    pad(
      t.hours.logged ? "- With the tool" : "- With the tool, estimated",
      `${t.hours.steady} hours a week (${t.hours.goneSteady}% gone)${t.hours.logged ? `, reply time logged at ${t.hours.logged.minutes} minutes a day` : ". Reply time is still an assumption: nothing has been logged"}`,
    ),
    "",
    ...(t.cards.lastYear
      ? ["FAILED CARDS", pad("- Written off unpaid in the last full year", `${usd(t.cards.lastYear.amount)} on ${t.cards.lastYear.invoices} invoices`), pad("- Open now", `${t.cards.open} (${usd(t.cards.openAmount)})`), pad("- Notice wording", t.cards.approved ? "approved" : "waiting for the VP Finance to approve"), ""]
      : []),
    `Detail: ${appUrl}/targets`,
    "",
    "Sent by the collections desk every Monday.",
  ];
  return { subject: `Collections desk: weekly note, ${t.asOf}`, body: lines.join("\n") };
}
