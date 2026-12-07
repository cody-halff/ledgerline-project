import { usd } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (iso: string) => `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(2, 4)}`;
const thousands = (n: number) => `$${Math.round(n / 1000)}k`;

/**
 * Overdue balance at each month end, one series, so one hue. The same month a year ago and the seasonal
 * low are labelled because they are the fair comparisons; every bar gives its figure on hover and the
 * table underneath carries the same numbers for anyone who cannot use the chart.
 */
export function OverdueHistory({ history }: { history: { month: string; overdue: number; invoices: number }[] }) {
  if (history.length < 13) return null;
  const today = history[history.length - 1];
  const yearAgo = history[0];
  const low = history.slice(1).reduce((a, b) => (b.overdue < a.overdue ? b : a));
  // The COO's target: a third down within two quarters. Two quarters on from the books date is the
  // same season as the month six back, so that month is the baseline.
  const baseline = history[history.length - 7];
  const target = Math.round((baseline.overdue * 2) / 3);
  const max = Math.max(...history.map((h) => h.overdue));
  const marked = new Set([today.month, yearAgo.month, baseline.month]);
  const pctOf = (n: number) => `${(n / max) * 100}%`;

  return (
    <div className="rounded-lg border border-rule bg-surface p-4 text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Overdue at each month end</h2>
        <p className="text-muted">Rebuilt from the invoice ledger</p>
      </div>
      <div className="relative mt-6 h-44" role="img" aria-label={`Overdue balance at month end, ${label(yearAgo.month)} to ${label(today.month)}. Figures are in the table below.`}>
        {/* Drawn above the bars, and the label boxed, so both stay readable where they cross them. */}
        <div className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-ink/60" style={{ bottom: pctOf(target) }}>
          <span className="absolute right-1 top-0 -translate-y-1/2 rounded-md border border-ink/40 bg-surface px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-ink shadow-sm">
            Target for {label(nextYear(baseline.month))}: {usd(target)}
          </span>
        </div>
        <div className="flex h-full items-end gap-[2px]">
          {history.map((h) => (
            <div key={h.month} className="group relative flex h-full flex-1 items-end justify-center">
              <div className={`w-full max-w-9 rounded-t-[4px] ${marked.has(h.month) ? "bg-chase" : "bg-chase/45"} group-hover:bg-ink`} style={{ height: pctOf(h.overdue) }} />
              {marked.has(h.month) && (
                <span className="pointer-events-none absolute text-[12px] font-semibold whitespace-nowrap" style={{ bottom: `calc(${pctOf(h.overdue)} + 2px)` }}>
                  {thousands(h.overdue)}
                </span>
              )}
              <span className="pointer-events-none absolute -top-1 z-10 hidden rounded-md bg-ink px-2 py-1 text-[12px] whitespace-nowrap text-surface group-hover:block">
                {label(h.month)}: {usd(h.overdue)}, {h.invoices} invoices
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex gap-[2px] text-[11px] text-muted">
        {history.map((h) => (
          <span key={h.month} className={`flex-1 text-center ${marked.has(h.month) ? "font-semibold text-ink" : ""}`}>
            {MONTHS[+h.month.slice(5, 7) - 1]}
          </span>
        ))}
      </div>
      <table className="mt-4 w-full">
        <caption className="sr-only">The comparisons that matter for the target</caption>
        <tbody>
          <tr className="border-t border-rule/70">
            <td className="py-1.5 text-muted">Today, {label(today.month)}</td>
            <td className="py-1.5 text-right font-semibold">{usd(today.overdue)}</td>
            <td className="py-1.5 pl-4 text-muted">Autumn peak: annual renewals fall due</td>
          </tr>
          <tr className="border-t border-rule/70">
            <td className="py-1.5 text-muted">Same month last year, {label(yearAgo.month)}</td>
            <td className="py-1.5 text-right font-semibold">{usd(yearAgo.overdue)}</td>
            <td className="py-1.5 pl-4 text-muted">It fell to {usd(baseline.overdue)} by {label(baseline.month)} with no tool</td>
          </tr>
          <tr className="border-t border-rule/70">
            <td className="py-1.5 text-muted">Fair baseline, {label(baseline.month)}</td>
            <td className="py-1.5 text-right font-semibold">{usd(baseline.overdue)}</td>
            <td className="py-1.5 pl-4 text-muted">
              A third down means {usd(target)} or less at {label(nextYear(baseline.month))}
            </td>
          </tr>
          <tr className="border-t border-rule/70">
            <td className="py-1.5 text-muted">Lowest in the year, {label(low.month)}</td>
            <td className="py-1.5 text-right font-semibold">{usd(low.overdue)}</td>
            <td className="py-1.5 pl-4 text-muted">Judging against today would count this seasonal fall as a win</td>
          </tr>
        </tbody>
      </table>
      <table className="sr-only">
        <caption>Overdue balance at each month end</caption>
        <tbody>
          {history.map((h) => (
            <tr key={h.month}>
              <th scope="row">{label(h.month)}</th>
              <td>{usd(h.overdue)}</td>
              <td>{h.invoices} invoices</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function nextYear(iso: string) {
  return `${+iso.slice(0, 4) + 1}${iso.slice(4)}`;
}
