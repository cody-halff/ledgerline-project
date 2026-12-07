import type { HoursRow } from "@/lib/targets";

/**
 * The AR Specialist's week on collections, before and with the tool, as bars on one scale.
 * One hue per task, the same in every bar; each segment carries its own figure, and the table
 * underneath has the same numbers with what they are built from.
 */
const TASK_COLOR = ["bg-person", "bg-chase", "bg-hold"];

export function HoursChart({ rows, today, review, steady, estimated }: { rows: HoursRow[]; today: number; review: number; steady: number; estimated: boolean }) {
  const bars: { label: string; total: number; values: number[]; note: string }[] = [
    { label: "Today", total: today, values: rows.map((r) => r.today), note: "By hand" },
    { label: "First two weeks", total: review, values: rows.map((r) => r.review), note: "Every reminder reviewed" },
    { label: "After that", total: steady, values: rows.map((r) => r.steady), note: "Courtesy and first reminders automatic" },
  ];
  const saved = Math.round((today - steady) * 10) / 10;
  const h = (n: number) => `${n.toFixed(1)} h`;
  return (
    <div className="rounded-lg border border-rule bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[15px] font-semibold">
          {h(saved)} a week back{estimated ? ", estimated" : ""}: about {Math.round((saved * 52) / 10) * 10} hours a year
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          {rows.map((r, i) => (
            <li key={r.task} className="flex items-center gap-1.5">
              <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-sm ${TASK_COLOR[i]}`} />
              {r.task}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-4 space-y-3" role="img" aria-label={`Hours a week on collections: ${h(today)} today, ${h(review)} in the first two weeks, ${h(steady)} after that. The table below has the detail.`}>
        {bars.map((b) => (
          <div key={b.label} className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-3">
            <div>
              <p className="font-semibold">{b.label}</p>
              <p className="text-[12px] text-muted">{b.note}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex h-9 gap-[2px]" style={{ width: `${(b.total / today) * 100}%`, minWidth: "7rem" }}>
                {b.values.map((v, i) => (
                  <div
                    key={rows[i].task}
                    className={`flex items-center justify-center overflow-hidden text-[12px] font-semibold text-surface first:rounded-l-[4px] last:rounded-r-[4px] ${TASK_COLOR[i]}`}
                    style={{ flexGrow: v, flexBasis: 0, minWidth: "0.5rem" }}
                    title={`${rows[i].task}: ${h(v)}`}
                  >
                    {v / today >= 0.09 ? h(v) : ""}
                  </div>
                ))}
              </div>
              <span className="text-[15px] font-semibold whitespace-nowrap">{h(b.total)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
