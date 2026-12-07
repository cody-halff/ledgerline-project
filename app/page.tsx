import Link from "next/link";
import { Actions } from "@/components/Actions";
import { DataTable, type Column, type Row } from "@/components/DataTable";
import { OverdueHistory } from "@/components/OverdueHistory";
import { Shell } from "@/components/Shell";
import { RULES } from "@/lib/engine/rules";
import { pct, shortDate, usd } from "@/lib/format";
import { GROUP_ORDER, GROUP_STYLE, STRIP_ORDER } from "@/lib/groups";
import { getLatestRun, type LatestRun } from "@/lib/read";
import { getReaderStats } from "@/lib/reader";

export const dynamic = "force-dynamic";

const GROUP_COLUMNS: Column[] = [
  { key: "group", label: "Group", type: "group" },
  { key: "share", label: "Share of overdue", type: "pct" },
  { key: "overdue", label: "Overdue", type: "money", total: true },
  { key: "overdue_n", label: "Overdue invoices", type: "number", total: true },
  { key: "open", label: "All open", type: "money", total: true },
  { key: "open_n", label: "Open invoices", type: "number", total: true },
  { key: "next", label: "What happens" },
];

export default async function OverviewPage() {
  let run: LatestRun | null = null;
  let problem: string | null = null;
  try {
    run = await getLatestRun();
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }

  const reader = run ? await getReaderStats().catch(() => null) : null;

  if (!run) {
    return (
      <Shell run={null} current="overview">
        <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-2 text-muted">Nothing is loaded yet. Loading the data room takes about a minute.</p>
        {problem && <p className="mt-3 text-card">The database could not be read: {problem}</p>}
        <div className="mt-4">
          <Actions hasData={false} />
        </div>
      </Shell>
    );
  }

  const s = run.summary;
  const g = s.groups;
  const held = g.disputed.overdueAmount + g.cash_to_apply.overdueAmount + g.on_hold.overdueAmount;
  const heldN = g.disputed.overdueCount + g.cash_to_apply.overdueCount + g.on_hold.overdueCount;
  const feedFresh = run.feed_date !== null && run.feed_date >= run.as_of;

  const groupRows: Row[] = GROUP_ORDER.map((key) => ({
    group: key,
    share: s.overdueAmount ? (g[key].overdueAmount / s.overdueAmount) * 100 : 0,
    overdue: g[key].overdueAmount,
    overdue_n: g[key].overdueCount,
    open: g[key].amount,
    open_n: g[key].count,
    next: GROUP_STYLE[key].next,
  }));

  const steps = RULES.reduce<number[]>((acc, _rule, i) => {
    acc.push(i === 0 ? s.open : acc[i - 1] - g[RULES[i - 1].yes].count);
    return acc;
  }, []);

  const strip = STRIP_ORDER.map((key) => ({ key, share: s.overdueAmount ? (g[key].overdueAmount / s.overdueAmount) * 100 : 0 }))
    .filter((x) => x.share > 0)
    .sort((a, b) => b.share - a.share);

  return (
    <Shell run={run} current="overview">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
          <p className="text-[13px] text-muted">
            Sorted {new Date(run.finished_at ?? run.started_at).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" })} Central
          </p>
        </div>
        <Actions hasData />
      </div>

      <section aria-label="Key figures" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="AR overdue" value={usd(s.overdueAmount)} share={pct(s.overdueAmount, s.openAmount)} of="of open AR" note={`${s.overdue} invoices, ${s.overdueCustomers} customers`} />
        <Kpi label="Waiting on a reminder" value={usd(g.clear_to_chase.overdueAmount)} share={pct(g.clear_to_chase.overdueAmount, s.overdueAmount)} of="of overdue" note={`${g.clear_to_chase.overdueCount} invoices`} />
        <Kpi label="Held from chasing" value={usd(held)} share={pct(held, s.overdueAmount)} of="of overdue" note={`${heldN} invoices: disputed, paid or on hold`} />
        <Kpi label="Open AR" value={usd(s.openAmount)} note={`${s.open} invoices`} />
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-[15px] font-semibold">Overdue by group</h2>
        <DataTable columns={GROUP_COLUMNS} rows={groupRows} defaultSort={{ key: "share", dir: "desc" }} exportName="overdue-by-group" />
        <div className="mt-3 rounded-lg border border-rule bg-surface p-3">
          <div className="flex h-9 w-full overflow-hidden rounded-md" role="img" aria-label="Share of overdue balance by group">
            {strip.map(({ key, share }) => (
              <div
                key={key}
                className={`${GROUP_STYLE[key].bg} flex items-center justify-center border-r border-surface text-[12px] font-semibold text-white last:border-r-0`}
                style={{ width: `${share}%`, minWidth: 4 }}
                title={`${GROUP_STYLE[key].label}: ${usd(g[key].overdueAmount)} (${share.toFixed(0)}%)`}
              >
                {share >= 5 ? `${share.toFixed(0)}%` : ""}
              </div>
            ))}
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
            {strip.map(({ key, share }) => (
              <li key={key} className="inline-flex items-center gap-1.5">
                <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-sm ${GROUP_STYLE[key].bg}`} />
                <Link href={`/group/${key}`} className="hover:underline">
                  {GROUP_STYLE[key].label}
                </Link>
                <span className="font-semibold">{share.toFixed(0)}%</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mt-8 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        {s.history && <OverdueHistory history={s.history} />}
        <div className="rounded-lg border border-rule bg-surface p-4 text-[13px]">
          <h2 className="text-[15px] font-semibold">Reminders to customers who had already paid</h2>
          <p className="text-muted">Last 12 months, replayed on 2,559 receipts</p>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-md border border-rule px-3 py-2.5">
              <dt className="text-muted">Reading QuickBooks status alone</dt>
              <dd className="mt-1 text-3xl font-semibold tracking-tight">120</dd>
            </div>
            <div className="rounded-md border border-rule px-3 py-2.5">
              <dt className="text-muted">With the payment check</dt>
              <dd className="mt-1 text-3xl font-semibold tracking-tight">0</dd>
            </div>
          </dl>
          <p className="mt-3 max-w-[60ch]">
            This is what went wrong with the last collections tool: it chased a customer who had paid by wire before the cash was applied. Each of the 120 is
            an invoice that was paid but still showed as open on the day a reminder fell due.
          </p>
          <p className="mt-2 text-muted">On deliberately damaged bank lines the check still proposed no wrong invoice and missed 7 of 2,559 (0.3%).</p>
        </div>
      </section>

      <section className="mt-8 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <div>
          <h2 className="mb-2 text-[15px] font-semibold">How the {s.open} open invoices were sorted</h2>
          <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-rule bg-bg/60 text-muted">
                  <th className="px-3 py-2 font-medium">Order</th>
                  <th className="px-3 py-2 font-medium">Question asked of each invoice</th>
                  <th className="px-3 py-2 font-medium">If yes</th>
                  <th className="px-3 py-2 text-right font-medium">Invoices</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                  <th className="px-3 py-2 text-right font-medium">Carry on</th>
                </tr>
              </thead>
              <tbody>
                {RULES.map((rule, i) => {
                  const t = g[rule.yes];
                  const last = i === RULES.length - 1;
                  return (
                    <tr key={rule.id} className="border-b border-rule/70 align-top last:border-b-0">
                      <td className="px-3 py-2 text-muted">{i + 1}</td>
                      <td className="px-3 py-2">
                        {rule.question}
                        <span className="block text-[12px] text-muted">{rule.why}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <Link href={`/group/${rule.yes}`} className="inline-flex items-center gap-2 font-medium hover:underline">
                          <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-sm ${GROUP_STYLE[rule.yes].bg}`} />
                          {rule.yesLabel}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-right">{t.count}</td>
                      <td className="px-3 py-2 text-right font-medium">{usd(t.amount)}</td>
                      <td className="px-3 py-2 text-right text-muted">{last ? "" : steps[i] - t.count}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[12px] text-muted">
            An invoice stops at the first yes. The table is generated from the rules the tool runs.
          </p>
        </div>

        <div className="space-y-6">
          <div>
            <h2 className="mb-2 text-[15px] font-semibold">Checks on this run</h2>
            <dl className="divide-y divide-rule rounded-lg border border-rule bg-surface text-[13px]">
              <Fact term="Sent to a top account unread" value={String(s.topAccountSentUnread)} note="Must be 0" />
              <Fact term="Sending without review" value={String(s.autoSend)} note="Off until drafts are rarely edited" />
              <Fact
                term="Reminders to send"
                value={String(s.reminders?.toSend ?? (s.toApprove ?? 0) + s.personRead)}
                note={s.reminders ? `${s.reminders.sent} sent, ${s.reminders.edited} of them edited first` : undefined}
              />
              <Fact
                term="Receipts read through"
                value={shortDate(run.feed_date) || "No file"}
                note={feedFresh ? "Fresh" : "Stale: non-card reminders held"}
                warn={!feedFresh}
              />
              <Fact term="Receipts not applied" value={`${s.unappliedPayments} (${usd(s.unappliedAmount)})`} note={`Holding ${g.cash_to_apply.count} invoices`} />
              <Fact
                term="Receipts the tool cannot place"
                value={String(s.unplaced?.count ?? 0)}
                note={s.unplaced?.count ? "Automatic sending stopped until a person places them" : "Any would stop automatic sending"}
                warn={Boolean(s.unplaced?.count)}
              />
              <Fact
                term="Collections Desk AI Reader"
                value={`${s.aiReads - (s.reader?.stale ?? 0)} of ${s.ticketsRead} tickets`}
                note={
                  s.aiReads === 0
                    ? "Not run yet: keyword rules only"
                    : s.reader?.stale
                      ? `${s.reader.stale} waiting for a re-read under the new instruction`
                      : `Runs on every refresh, ${s.reader?.tag.split(" / ")[1] ?? ""}`
                }
                warn={s.aiReads === 0 || Boolean(s.reader?.stale)}
              />
              {s.readComparison && s.aiReads > 0 && (
                <Fact
                  term="Reader against keyword rules"
                  value={`${s.readComparison.aiOnly.length} added, ${s.readComparison.ruleOnly.length} rejected`}
                  note={`${s.readComparison.both.length} agreed${s.readComparison.ruleOnly.length ? `. Rejected: ${s.readComparison.ruleOnly.slice(0, 4).join(", ")}` : ""}`}
                />
              )}
              {s.review?.readTwice !== undefined && s.review.readTwice > 0 && (
                <Fact
                  term="Tickets read twice, answers differed"
                  value={`${s.review.disagreed ?? 0} of ${s.review.readTwice}`}
                  note={`${s.review.disagreedHolding ?? 0} holding an invoice, sent to AI Reader checks`}
                />
              )}
              {reader && reader.reread > 0 && (
                <Fact
                  term="Re-read under the new instruction"
                  value={`${reader.changed.length} of ${reader.reread} changed`}
                  note={reader.changed.length ? reader.changed.map((c) => c.ticket_id).slice(0, 6).join(", ") : undefined}
                />
              )}
              {s.personOnly && (
                <Fact
                  term="Reminders only a person may send, last 7 days"
                  value={String(s.personOnly.thisWeek)}
                  note={
                    s.personOnly.thisWeek >= s.personOnly.alertAt
                      ? `At or over the warning level of ${s.personOnly.alertAt}: the old job is coming back`
                      : `Second, final and top accounts. Warning at ${s.personOnly.alertAt}`
                  }
                  warn={s.personOnly.thisWeek >= s.personOnly.alertAt}
                />
              )}
              {s.disputes && (
                <Fact
                  term="Disputes waiting on a person"
                  value={String(s.disputes.toDecide + s.disputes.toApprove + s.disputes.toReissue)}
                  note={`${s.disputes.notSent} briefs not sent, ${s.disputes.pastClock} past the clock, ${s.disputes.corrected + s.disputes.stands} resolved`}
                  warn={s.disputes.pastClock > 0}
                />
              )}
              {s.review && (
                <Fact
                  term="Reader holds for a person to check"
                  value={`${s.review.toReview} (${usd(s.review.toReviewAmount)})`}
                  note={`Holding ${usd(s.review.threshold)} or more. ${s.review.confirmed} confirmed, ${s.review.rejected} overruled so far`}
                />
              )}
              <Fact term="Top accounts" value={String(s.topAccounts)} note={`ARR ${usd(s.topAccountThreshold)} or more`} />
            </dl>
          </div>
          <div>
            <h2 className="mb-2 text-[15px] font-semibold">Payment check, replayed on 2,559 past receipts</h2>
            <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-rule bg-bg/60 text-muted">
                    <th className="px-3 py-2 font-medium">Result</th>
                    <th className="px-3 py-2 text-right font-medium">Bank lines as is</th>
                    <th className="px-3 py-2 text-right font-medium">Degraded</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Right invoice outright", "97.4%", "77.0%"],
                    ["Held among several, to a person", "2.6%", "22.7%"],
                    ["Wrong invoice proposed", "0", "0"],
                    ["Paid invoice not held", "0", "7 (0.3%)"],
                  ].map((r) => (
                    <tr key={r[0]} className="border-b border-rule/70 last:border-b-0">
                      <td className="px-3 py-2">{r[0]}</td>
                      <td className="px-3 py-2 text-right">{r[1]}</td>
                      <td className="px-3 py-2 text-right">{r[2]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[12px] text-muted">
              A tool reading QuickBooks status alone would have sent 120 reminders for paid invoices in the last 12
              months. Degraded: names cut off or mistyped, memos blank, short payments.
            </p>
          </div>
        </div>
      </section>
    </Shell>
  );
}

function Kpi({ label, value, share, of, note }: { label: string; value: string; share?: string; of?: string; note?: string }) {
  return (
    <div className="rounded-lg border border-rule bg-surface px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tracking-tight">{value}</span>
        {share && (
          <span className="text-[13px] font-medium text-muted">
            {share} {of}
          </span>
        )}
      </p>
      {note && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
    </div>
  );
}

function Fact({ term, value, note, warn }: { term: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-3 py-2">
      <dt>
        {term}
        {note && <span className={`ml-2 text-[12px] ${warn ? "font-medium text-card" : "text-muted"}`}>{note}</span>}
      </dt>
      <dd className="whitespace-nowrap font-semibold">{value}</dd>
    </div>
  );
}
