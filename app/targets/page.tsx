import Link from "next/link";
import { HoursChart } from "@/components/HoursChart";
import { Shell } from "@/components/Shell";
import { Tile } from "@/components/Tile";
import { WeeklyNote } from "@/components/WeeklyNote";
import { db } from "@/lib/db";
import { emailStatus } from "@/lib/email";
import { shortDate, usd } from "@/lib/format";
import { getLatestRun } from "@/lib/read";
import { getSettings } from "@/lib/run";
import { loadTargets, weeklyNote, type ScoreRow } from "@/lib/targets";

export const dynamic = "force-dynamic";

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted";
const td = "px-3 py-2.5 align-top";
const TONE: Record<ScoreRow["status"], string> = {
  Met: "text-cash",
  "On track": "text-cash",
  Estimate: "text-hold",
  Watch: "text-hold",
  "Judged later": "text-ink",
  "Off track": "text-card",
};
const h = (n: number) => `${n.toFixed(1)} h`;

export default async function TargetsPage() {
  const run = await getLatestRun();
  const t = run ? await loadTargets() : null;
  if (!run || !t) {
    return (
      <Shell run={null} current="targets">
        <h1 className="text-xl font-semibold tracking-tight">Against the targets</h1>
        <p className="mt-2 text-[13px] text-muted">Load the data room from the overview first.</p>
      </Shell>
    );
  }
  const settings = await getSettings();
  const email = emailStatus(settings.email_mode);
  const note = weeklyNote(t, `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "ledgerline-project.vercel.app"}`);
  const { data: last } = await db().from("events").select("at").eq("action", "weekly_note_sent").order("id", { ascending: false }).limit(1);
  const lastSent = last?.[0]?.at ? shortDate(new Date(last[0].at as string).toLocaleDateString("en-CA", { timeZone: "America/Chicago" })) : null;
  const rise = t.cards.lastYear && t.cards.yearBefore && t.cards.yearBefore.amount ? Math.round((t.cards.lastYear.amount / t.cards.yearBefore.amount - 1) * 100) : null;

  return (
    <Shell run={run} current="targets">
      <div className="text-[13px]">
        <h1 className="text-xl font-semibold tracking-tight">Against the targets</h1>
        <p className="max-w-[90ch] text-muted">The COO&apos;s targets and conditions, each set against what the tool shows today. Estimates are marked as estimates.</p>

        <section aria-label="Key figures" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile label={t.hours.logged ? "AR Specialist's hours a week" : "AR Specialist's hours a week, estimated"} value={`${t.hours.today} to ${t.hours.steady}`} share={`${t.hours.goneSteady}%`} of="gone" note={`Target: 70% gone, under 5 hours. ${t.hours.logged ? "Reply time logged" : "Estimate until reply time is logged"}`} />
          <Tile label="Overdue today" value={usd(t.overdue.now)} note={t.overdue.target ? `Target ${usd(t.overdue.target)} or less by next ${t.overdue.baselineMonth?.slice(0, 3)}` : undefined} />
          <Tile
            label="Disputes past the 3-day clock"
            value={String(t.holders.reduce((a, x) => a + x.late, 0))}
            note={`${t.holders.reduce((a, x) => a + x.unsent, 0)} briefs not sent yet`}
            warn={t.holders.some((x) => x.late > 0)}
          />
          <Tile label="Person-only reminders, last 7 days" value={String(t.week.personOnly)} note={`Tell the COO if this nears ${t.week.alertAt}`} warn={t.week.personOnly >= t.week.alertAt} />
        </section>

        <section className="mt-8">
          <h2 className="text-[16px] font-semibold">Scorecard</h2>
          <div className="mt-2 overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full">
              <thead>
                <tr className="border-b border-rule">
                  <th className={`${th} w-[30%]`}>What the COO asked for</th>
                  <th className={`${th} w-[30%]`}>Where it stands</th>
                  <th className={`${th} w-[9%]`}>Status</th>
                  <th className={th}>Basis</th>
                </tr>
              </thead>
              <tbody>
                {t.score.map((r) => (
                  <tr key={r.target} className="border-b border-rule/70 last:border-b-0">
                    <td className={`${td} font-medium`}>{r.target}</td>
                    <td className={td}>{r.now}</td>
                    <td className={`${td} font-semibold ${TONE[r.status]}`}>{r.status}</td>
                    <td className={`${td} text-muted`}>
                      {r.detail}{" "}
                      {r.href && (
                        <Link href={r.href} className="text-accent hover:underline">
                          See it
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-[16px] font-semibold">Where the AR Specialist&apos;s 16 hours go</h2>
          <p className="max-w-[90ch] text-muted">
            Today&apos;s figures are the COO&apos;s own breakdown. The tool&apos;s figures are volumes from the last 12 months of the ledger multiplied by minutes per item, which are
            estimates until a first week is logged.
          </p>
          <div className="mt-2">
            <HoursChart rows={t.hours.rows} today={t.hours.today} review={t.hours.review} steady={t.hours.steady} estimated={!t.hours.logged} />
          </div>
          <div className="mt-3 overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full">
              <thead>
                <tr className="border-b border-rule">
                  <th className={th}>Task</th>
                  <th className={`${th} text-right`}>Today</th>
                  <th className={`${th} text-right`}>First two weeks, every reminder reviewed</th>
                  <th className={`${th} text-right`}>After courtesy and first go automatic</th>
                  <th className={`${th} w-[42%]`}>Built from</th>
                </tr>
              </thead>
              <tbody>
                {t.hours.rows.map((r) => (
                  <tr key={r.task} className="border-b border-rule/70">
                    <td className={`${td} font-medium`}>{r.task}</td>
                    <td className={`${td} text-right`}>{h(r.today)}</td>
                    <td className={`${td} text-right`}>{h(r.review)}</td>
                    <td className={`${td} text-right`}>{h(r.steady)}</td>
                    <td className={`${td} text-muted`}>{r.basis}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className={td}>Total a week</td>
                  <td className={`${td} text-right`}>{h(t.hours.today)}</td>
                  <td className={`${td} text-right`}>
                    {h(t.hours.review)} <span className="font-normal text-muted">({t.hours.goneReview}% gone)</span>
                  </td>
                  <td className={`${td} text-right`}>
                    {h(t.hours.steady)} <span className="font-normal text-muted">({t.hours.goneSteady}% gone)</span>
                  </td>
                  <td className={`${td} font-normal text-muted`}>Target: 70% gone, which is 4.8 hours or less.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-[16px] font-semibold">What moves the overdue balance</h2>
          <p className="max-w-[90ch] text-muted">
            {usd(t.overdue.now)} overdue today.{" "}
            {t.overdue.target && t.overdue.baseline
              ? `The target is ${usd(t.overdue.target)} or less next ${t.overdue.baselineMonth?.slice(0, 3)}, a third below ${t.overdue.baselineMonth}'s ${usd(t.overdue.baseline)}.`
              : ""}{" "}
            Most of it is not waiting on a reminder.
          </p>
          <div className="mt-2 overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full">
              <thead>
                <tr className="border-b border-rule">
                  <th className={th}>Piece</th>
                  <th className={`${th} text-right`}>Overdue</th>
                  <th className={`${th} text-right`}>Share</th>
                  <th className={`${th} text-right`}>Invoices</th>
                  <th className={th}>What clears it</th>
                  <th className={th}>Who</th>
                </tr>
              </thead>
              <tbody>
                {t.overdue.path.map((p) => (
                  <tr key={p.piece} className="border-b border-rule/70 last:border-b-0">
                    <td className={`${td} font-medium`}>{p.piece}</td>
                    <td className={`${td} text-right`}>{usd(p.overdue)}</td>
                    <td className={`${td} text-right`}>{t.overdue.now ? `${Math.round((p.overdue / t.overdue.now) * 100)}%` : ""}</td>
                    <td className={`${td} text-right`}>{p.invoices}</td>
                    <td className={td}>{p.clears}</td>
                    <td className={td}>{p.who}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-[16px] font-semibold">Who is sitting on a dispute</h2>
          <div className="mt-2 overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full">
              <thead>
                <tr className="border-b border-rule">
                  <th className={th}>With</th>
                  <th className={th}>Next step</th>
                  <th className={`${th} text-right`}>Disputes</th>
                  <th className={`${th} text-right`}>Held</th>
                  <th className={`${th} text-right`}>Brief not sent</th>
                  <th className={`${th} text-right`}>Past the clock</th>
                </tr>
              </thead>
              <tbody>
                {t.holders.length === 0 && (
                  <tr>
                    <td colSpan={6} className={`${td} text-muted`}>
                      Nobody is holding a dispute.
                    </td>
                  </tr>
                )}
                {t.holders.map((x) => (
                  <tr key={x.who} className="border-b border-rule/70 last:border-b-0">
                    <td className={`${td} font-medium`}>{x.who}</td>
                    <td className={td}>{x.step}</td>
                    <td className={`${td} text-right`}>{x.count}</td>
                    <td className={`${td} text-right`}>{usd(x.held)}</td>
                    <td className={`${td} text-right`}>{x.unsent}</td>
                    <td className={`${td} text-right ${x.late ? "font-semibold text-card" : ""}`}>{x.late}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {t.cards.lastYear && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold">Not one of the targets, but money: failed cards</h2>
            <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Tile label="Written off, last full year" value={usd(t.cards.lastYear.amount)} note={`${t.cards.lastYear.invoices} card invoices that reached 150 days unpaid`} />
              <Tile label="The year before" value={usd(t.cards.yearBefore?.amount ?? 0)} note={`${t.cards.yearBefore?.invoices ?? 0} invoices${rise !== null ? `. Up ${rise}% since` : ""}`} />
              <Tile label="Failed cards open now" value={String(t.cards.open)} note={`${usd(t.cards.openAmount)}. Written off at 150 days if still unpaid`} />
              <Tile label="Card notice wording" value={t.cards.approved ? "Approved" : "To approve"} note={t.cards.approved ? "A person sends each notice" : "Waiting for the VP Finance, on Reminders"} warn={!t.cards.approved} />
            </div>
          </section>
        )}

        <div className="mt-8">
          <WeeklyNote subject={note.subject} body={note.body} lastSent={lastSent} live={email.live} to={settings.weekly_note_to || null} />
        </div>
      </div>
    </Shell>
  );
}
