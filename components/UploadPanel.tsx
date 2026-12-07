"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function UploadPanel({
  kinds,
  recent,
  historyRows,
}: {
  kinds: { label: string; needs: string; also: string }[];
  recent: { when: string; text: string }[];
  /** Reminders on record from before the tool, loaded from a file. */
  historyRows: number;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/upload", { method: "POST", headers: { "content-type": "text/csv" }, body: await file.text() });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The file was not loaded.");
      setMessage({
        ok: true,
        text: `${body.label}: ${body.rows} rows read, ${body.added} new, ${body.updated} updated${body.skipped ? `, ${body.skipped} skipped` : ""}${body.latest ? `, latest date ${body.latest}` : ""}. ${(body.notes as string[]).join(" ")} Invoices sorted again.`,
      });
      if (input.current) input.current.value = "";
      setName(null);
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function clearHistory() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/upload", { method: "DELETE" });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The history was not removed.");
      setMessage({ ok: true, text: `Removed ${body.removed} loaded reminders. Automatic sending is held again until history is loaded.` });
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
  const td = "px-3 py-2 align-top";
  return (
    <section aria-label="Add a file" className="rounded-lg border border-rule bg-surface text-[13px]">
      <div className="flex flex-wrap items-center gap-3 border-b border-rule px-3 py-2.5">
        <h2 className="mr-auto text-[15px] font-semibold">Add a file</h2>
        <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-rule bg-surface px-3 font-medium focus-within:outline-2 focus-within:outline-accent">
          {name ?? "Choose a CSV file"}
          <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => setName(e.target.files?.[0]?.name ?? null)} />
        </label>
        <button onClick={upload} disabled={busy || !name} className="h-8 rounded-md bg-ink px-3 font-medium text-surface disabled:opacity-50">
          {busy ? "Loading and sorting…" : "Load it"}
        </button>
      </div>
      {message && (
        <p role="status" className={`border-b border-rule px-3 py-2 ${message.ok ? "" : "font-medium text-card"}`}>
          {message.text}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-rule/70">
              <th className={th}>The tool takes</th>
              <th className={th}>Recognised by these columns</th>
              <th className={th}>Other columns it reads</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((k) => (
              <tr key={k.label} className="border-b border-rule/70 last:border-b-0">
                <td className={`${td} font-medium whitespace-nowrap`}>{k.label}</td>
                <td className={td}>{k.needs}</td>
                <td className={`${td} text-muted`}>{k.also}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-rule px-3 py-2 text-muted">
        The file type is worked out from the header row. Rows are matched on their id: new rows are added and existing rows updated, so the same file can be
        loaded twice safely. Column layouts follow the data room exports.
        {recent.length > 0 && (
          <>
            {" "}
            Last loaded: {recent.map((r) => `${r.text} (${r.when})`).join("; ")}.
          </>
        )}
        {historyRows > 0 && (
          <>
            {" "}
            {historyRows} reminders from before the tool are on record.{" "}
            <button onClick={clearHistory} disabled={busy} className="text-accent hover:underline disabled:opacity-50">
              Remove them to load a corrected file
            </button>
            .
          </>
        )}
      </p>
    </section>
  );
}
