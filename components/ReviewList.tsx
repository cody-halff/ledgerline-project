"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type ReviewItem = {
  ticket_id: string;
  customer: string;
  created: string;
  ticket_status: string;
  subject: string;
  body: string;
  conclusion: string;
  summary: string | null;
  quote: string | null;
  invoices: { id: string; amount: string; group: string }[];
  held: string;
  state: "to_check" | "confirmed" | "below" | "overruled";
  note: string | null;
};

const TABS: { key: ReviewItem["state"]; label: string; empty: string }[] = [
  { key: "to_check", label: "To check", empty: "Nothing to check. New reads above the review value appear here." },
  { key: "confirmed", label: "Confirmed", empty: "No reads confirmed yet." },
  { key: "overruled", label: "Overruled", empty: "No reads overruled yet. Overruled reads are shown to the reader as examples." },
  { key: "below", label: "Below review value", empty: "Every hold is above the review value." },
];

export function ReviewList({ items, threshold }: { items: ReviewItem[]; threshold: string }) {
  const router = useRouter();
  const firstWithItems = TABS.find((t) => items.some((i) => i.state === t.key))?.key ?? "to_check";
  const [tab, setTab] = useState<ReviewItem["state"]>(firstWithItems);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function send(ticketId: string, verdict: "confirmed" | "rejected" | "undo", why?: string) {
    setBusy(ticketId);
    setError(null);
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticket_id: ticketId, verdict, note: why }),
      });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The check was not saved.");
      setRejecting(null);
      setNote("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const shown = items.filter((i) => i.state === tab);
  const btn = "h-8 rounded-md px-3 text-[13px] font-medium disabled:opacity-50";

  return (
    <div>
      <div role="tablist" aria-label="Reads by status" className="flex flex-wrap gap-1 border-b border-rule">
        {TABS.map((t) => {
          const n = items.filter((i) => i.state === t.key).length;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${
                tab === t.key ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t.label} <span className="font-normal text-muted">{n}</span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-card">
          {error}
        </p>
      )}
      {tab === "below" && shown.length > 0 && (
        <p className="mt-3 text-[13px] text-muted">Holding less than {threshold} each, so not queued. They can still be checked.</p>
      )}
      {shown.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted">{TABS.find((t) => t.key === tab)?.empty}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {shown.map((i) => (
            <li key={i.ticket_id} className="rounded-lg border border-rule bg-surface">
              <div className="grid gap-4 p-4 lg:grid-cols-[14rem_minmax(0,1fr)_auto]">
                <div className="text-[13px]">
                  <p className="text-[14px] font-semibold">{i.customer}</p>
                  {i.invoices.length > 0 && (
                    <>
                      <p className="mt-1 text-xl font-semibold tracking-tight">{i.held}</p>
                      <ul className="text-muted">
                        {i.invoices.map((v) => (
                          <li key={v.id}>
                            {v.id}, {v.amount}, {v.group}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <p className="mt-2 text-muted">
                    Ticket {i.ticket_id}, {i.created}, {i.ticket_status}
                  </p>
                </div>
                <div className="min-w-0 text-[13px]">
                  <p>
                    <span className="text-muted">Reader says </span>
                    <span className="font-semibold">{i.conclusion}</span>
                  </p>
                  {i.summary && <p className="mt-1 max-w-[70ch]">{i.summary}</p>}
                  {i.quote && (
                    <blockquote className="mt-2 max-w-[70ch] border-l-2 border-rule pl-3 text-ink/80">“{i.quote}”</blockquote>
                  )}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-accent">Full ticket</summary>
                    <p className="mt-2 font-medium">{i.subject}</p>
                    <p className="mt-1 max-w-[70ch] whitespace-pre-line text-ink/80">{i.body}</p>
                  </details>
                  {i.note && (
                    <p className="mt-2">
                      <span className="text-muted">Reason given </span>
                      {i.note}
                    </p>
                  )}
                </div>
                <div className="flex flex-row flex-wrap items-start gap-2 lg:flex-col lg:items-stretch">
                  {(i.state === "to_check" || i.state === "below") && (
                    <>
                      <button onClick={() => send(i.ticket_id, "confirmed")} disabled={busy !== null} className={`${btn} bg-ink text-surface`}>
                        {busy === i.ticket_id ? "Saving…" : "Confirm hold"}
                      </button>
                      <button
                        onClick={() => {
                          setRejecting(rejecting === i.ticket_id ? null : i.ticket_id);
                          setNote("");
                        }}
                        disabled={busy !== null}
                        aria-expanded={rejecting === i.ticket_id}
                        className={`${btn} border border-rule bg-surface`}
                      >
                        Not a reason to hold
                      </button>
                    </>
                  )}
                  {(i.state === "confirmed" || i.state === "overruled") && (
                    <button onClick={() => send(i.ticket_id, "undo")} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                      {busy === i.ticket_id ? "Saving…" : "Undo check"}
                    </button>
                  )}
                </div>
              </div>
              {rejecting === i.ticket_id && (
                <form
                  className="flex flex-wrap items-end gap-2 border-t border-rule px-4 py-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(i.ticket_id, "rejected", note);
                  }}
                >
                  <label className="min-w-0 flex-1 text-[13px]">
                    <span className="text-muted">Why not? The reader is shown this on later tickets.</span>
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={500}
                      autoFocus
                      className="mt-1 block h-8 w-full rounded-md border border-rule bg-surface px-2"
                    />
                  </label>
                  <button type="submit" disabled={busy !== null} className={`${btn} bg-ink text-surface`}>
                    {busy === i.ticket_id ? "Releasing…" : "Release hold"}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
