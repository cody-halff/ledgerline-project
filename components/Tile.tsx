/**
 * One headline figure. The label is a heading in its own band so the eye lands on what the number is
 * before the number itself; the note underneath says what it is made of.
 */
export function Tile({ label, value, note, share, of, warn }: { label: string; value: string; note?: string; share?: string; of?: string; warn?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-rule bg-surface">
      <h3 className="border-b border-rule bg-bg px-4 py-1.5 text-[13px] font-semibold text-ink">{label}</h3>
      <div className="px-4 py-2.5">
        <p className="flex items-baseline gap-2">
          <span className={`text-2xl font-semibold tracking-tight ${warn ? "text-card" : ""}`}>{value}</span>
          {share && (
            <span className="text-[13px] font-medium text-muted">
              {share} {of}
            </span>
          )}
        </p>
        {note && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
      </div>
    </div>
  );
}
