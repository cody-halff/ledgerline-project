/**
 * One headline figure. The label is a heading in one dark band, the same on every page, so the eye lands on what the number is
 * before the number itself; the note underneath says what it is made of.
 */
export function Tile({ label, value, note, share, of, warn }: { label: string; value: string; note?: string; share?: string; of?: string; warn?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-ink/20 bg-surface">
      <h3 className="bg-ink px-4 py-1.5 text-[13px] font-semibold text-surface">{label}</h3>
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
