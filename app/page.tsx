import Link from "next/link";
import { Actions } from "@/components/Actions";
import { Header } from "@/components/Header";
import { RULES } from "@/lib/engine/rules";
import { pct, shortDate, usd } from "@/lib/format";
import { GROUP_STYLE, STRIP_ORDER } from "@/lib/groups";
import { getLatestRun, type LatestRun } from "@/lib/read";

export const dynamic = "force-dynamic";

export default async function StatusPage() {
  let run: LatestRun | null = null;
  let problem: string | null = null;
  try {
    run = await getLatestRun();
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }

  if (!run) {
    return (
      <>
        <Header current="status" />
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-16">
          <h1 className="max-w-2xl font-serif text-4xl leading-tight">Nothing has been loaded yet.</h1>
          <p className="mt-4 max-w-xl text-muted">
            Load the data room exports to sort every open invoice. It takes about a minute.
          </p>
          {problem && (
            <p className="mt-4 max-w-xl border-l-4 border-card pl-3 text-sm">
              The database could not be read: {problem}
            </p>
          )}
          <div className="mt-8">
            <Actions hasData={false} />
          </div>
        </main>
      </>
    );
  }

  const s = run.summary;
  const g = s.groups;
  const chase = g.clear_to_chase.overdueAmount;
  const feedFresh = run.feed_date !== null && run.feed_date >= run.as_of;
  const steps = RULES.reduce<{ before: number }[]>((acc, rule, i) => {
    const before = i === 0 ? s.open : acc[i - 1].before - g[RULES[i - 1].yes].count;
    return [...acc, { before }];
  }, []);

  return (
    <>
      <Header current="status" asOf={run.as_of} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pt-12 pb-20">
        <h1 className="max-w-4xl font-serif text-4xl leading-[1.12] tracking-tight sm:text-5xl">
          {usd(s.overdueAmount)} is overdue. {usd(chase)} of it is waiting on a reminder.
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-muted">
          The rest is disputed, already paid, a failed card, or needs a person. {s.overdue} overdue invoices
          across {s.overdueCustomers} customers, each sorted into one place with a reason.
        </p>

        <section aria-label="Where the overdue balance sits" className="mt-10">
          <div className="flex h-14 w-full overflow-hidden rounded-sm">
            {STRIP_ORDER.map((key, i) => {
              const share = s.overdueAmount ? (g[key].overdueAmount / s.overdueAmount) * 100 : 0;
              if (share === 0) return null;
              return (
                <div
                  key={key}
                  className={`strip-seg ${GROUP_STYLE[key].bg} border-r-2 border-paper last:border-r-0`}
                  style={{ width: `${share}%`, minWidth: 6, animationDelay: `${i * 60}ms` }}
                  title={`${GROUP_STYLE[key].label}: ${usd(g[key].overdueAmount)}`}
                />
              );
            })}
          </div>
          <table className="mt-4 w-full text-left text-sm">
            <caption className="sr-only">Overdue balance by group</caption>
            <thead className="text-muted">
              <tr className="border-b border-rule">
                <th className="py-2 pr-4 font-normal">Where it sits</th>
                <th className="py-2 pr-4 text-right font-normal">Invoices</th>
                <th className="py-2 pr-4 text-right font-normal">Overdue</th>
                <th className="py-2 pr-4 text-right font-normal">Share</th>
                <th className="hidden py-2 font-normal sm:table-cell">What happens</th>
              </tr>
            </thead>
            <tbody>
              {STRIP_ORDER.map((key) => (
                <tr key={key} className="border-b border-rule/70">
                  <td className="py-2.5 pr-4">
                    <Link href={`/queue#${key}`} className="inline-flex items-center gap-2.5 font-medium underline-offset-4 hover:underline">
                      <span aria-hidden className={`inline-block h-3 w-3 rounded-[2px] ${GROUP_STYLE[key].bg}`} />
                      {GROUP_STYLE[key].label}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-4 text-right">{g[key].overdueCount}</td>
                  <td className="py-2.5 pr-4 text-right font-medium">{usd(g[key].overdueAmount)}</td>
                  <td className="py-2.5 pr-4 text-right text-muted">{pct(g[key].overdueAmount, s.overdueAmount)}</td>
                  <td className="hidden py-2.5 text-muted sm:table-cell">{GROUP_STYLE[key].next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-14 grid gap-x-12 gap-y-10 lg:grid-cols-[1.5fr_1fr]">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">How the {s.open} open invoices were sorted</h2>
            <p className="mt-1 max-w-xl text-sm text-muted">
              Each invoice stops at the first question it answers yes to. This list is drawn from the rules the
              tool runs, so it always matches what the tool does.
            </p>
            <ol className="mt-6">
              {RULES.map((rule, i) => {
                const t = g[rule.yes];
                const before = steps[i].before;
                const last = i === RULES.length - 1;
                return (
                  <li key={rule.id} className="grid grid-cols-[2rem_1fr] gap-x-3 border-t border-rule py-4">
                    <span className="pt-0.5 text-sm text-muted">{i + 1}</span>
                    <div className="grid gap-x-6 gap-y-2 sm:grid-cols-[1fr_13rem]">
                      <div>
                        <p className="font-medium">{rule.question}</p>
                        <p className="mt-1 text-sm text-muted">{rule.why}</p>
                      </div>
                      <div className="text-sm">
                        <Link href={`/queue#${rule.yes}`} className={`font-semibold ${GROUP_STYLE[rule.yes].text} underline-offset-4 hover:underline`}>
                          {t.count} {last ? "left" : "yes"}: {rule.yesLabel}
                        </Link>
                        <p className="text-muted">{usd(t.amount)}</p>
                        {!last && (
                          <p className="mt-1 text-muted">
                            {before - t.count} of {before} carry on
                          </p>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="space-y-8">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Checks on this run</h2>
              <dl className="mt-4 divide-y divide-rule border-y border-rule text-sm">
                <Fact
                  term="Reminders to a top account without a person reading them"
                  value={String(s.topAccountSentUnread)}
                  note="Should always be zero."
                />
                <Fact
                  term="Bank and Stripe receipts read through"
                  value={shortDate(run.feed_date) || "No file"}
                  note={feedFresh ? "Fresh. Reminders may go." : "Stale. Reminders to wire, ACH and cheque payers are held."}
                  warn={!feedFresh}
                />
                <Fact
                  term="Receipts not yet applied in QuickBooks"
                  value={`${s.unappliedPayments}, ${usd(s.unappliedAmount)}`}
                  note={`${g.cash_to_apply.count} invoices held because of them.`}
                />
                <Fact
                  term="Support tickets read"
                  value={String(s.ticketsRead)}
                  note={
                    s.aiReads > 0
                      ? `${s.aiReads} by AI, ${s.ruleReads} flagged by rule.`
                      : `${s.ruleReads} flagged by rule. AI reading is the next step.`
                  }
                />
                <Fact
                  term="Top accounts"
                  value={String(s.topAccounts)}
                  note={`ARR of ${usd(s.topAccountThreshold)} or more.`}
                />
                <Fact
                  term="Reminders due, each needing approval"
                  value={String((s.toApprove ?? 0) + s.personRead)}
                  note={`${s.personRead} of them for a top account, a final notice or the VP Finance.`}
                />
                <Fact
                  term="Sending without review"
                  value={String(s.autoSend)}
                  note="Off to begin with. Every reminder is approved until drafts are rarely edited."
                />
              </dl>
            </div>
            <div className="border-l-4 border-cash pl-4">
              <p className="font-serif text-2xl leading-snug">120 wrong reminders a year, against none.</p>
              <p className="mt-2 text-sm text-muted">
                A tool reading only QuickBooks status would have sent 120 reminders for invoices already paid in
                the last 12 months. This payment check, replayed on all 2,559 wire, ACH and cheque receipts since
                2022, held every one.
              </p>
              <p className="mt-2 text-sm text-muted">
                With the bank lines deliberately degraded (cut-off names, typos, blank memos, short payments) it
                held 99.7%, never proposed a wrong invoice, and sent about one receipt in four to a person. The 7
                it missed were half-payments from a payer it could not recognise.
              </p>
            </div>
            <div>
              <Actions hasData />
              <p className="mt-3 text-xs text-muted">
                Last sorted {new Date(run.finished_at ?? run.started_at).toUTCString()}. Nothing is sent to
                customers from this build.
              </p>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

function Fact({ term, value, note, warn }: { term: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
      <dt>
        {term}
        {note && <span className={`block ${warn ? "font-medium text-card" : "text-muted"}`}>{note}</span>}
      </dt>
      <dd className="text-right text-base font-semibold">{value}</dd>
    </div>
  );
}
