"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";

export type ReviewItem = {
  ticket_id: string;
  customer: string;
  held: string;
  state: "to_check" | "confirmed" | "below" | "overruled";
  note: string | null;
  suggestion: {
    kind: "dispute" | "hold";
    action: string;
    why: string;
    claim: string | null;
    quote: string | null;
    quoteSource: string;
    ifConfirmed: string;
    ifOverruled: string;
  };
  invoices: { id: string; amount: string; due: string; late: string; group: string; type: string }[];
  account: { label: string; value: string }[];
  history: {
    ticket_id: string;
    opened: string;
    subject: string;
    category: string;
    from: string;
    status: string;
    replied: string;
    resolved: string;
    read: string;
    body: string;
    flagged: boolean;
  }[];
};

const TABS: { key: ReviewItem["state"]; label: string; empty: string }[] = [
  { key: "to_check", label: "To check", empty: "Nothing to check. New reads above the review value appear here." },
  { key: "confirmed", label: "Confirmed", empty: "No reads confirmed yet." },
  { key: "overruled", label: "Overruled", empty: "No reads overruled yet. Overruled reads are shown to the reader as examples." },
  { key: "below", label: "Below review value", empty: "Every hold is above the review value." },
];

const th = "px-3 py-1.5 text-left text-[12px] font-medium text-muted whitespace-nowrap";
const td = "px-3 py-1.5 align-top";

export function ReviewList({ items, threshold }: { items: ReviewItem[]; threshold: string }) {
  const router = useRouter();
  const firstWithItems = TABS.find((t) => items.some((i) => i.state === t.key))?.key ?? "to_check";
  const [tab, setTab] = useState<ReviewItem["state"]>(firstWithItems);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Which tickets have their text open, keyed by card then ticket. The flagged ticket starts open.
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [opened, setOpened] = useState<Record<string, boolean>>({});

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
        <ul className="mt-3 space-y-4">
          {shown.map((i) => {
            const accent = i.suggestion.kind === "dispute" ? "border-dispute bg-dispute/[0.05]" : "border-hold bg-hold/[0.06]";
            const accentText = i.suggestion.kind === "dispute" ? "text-dispute" : "text-hold";
            return (
              <li key={i.ticket_id} className="rounded-lg border border-rule bg-surface text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <h2 className="text-[15px] font-semibold">{i.customer}</h2>
                    {i.invoices.length > 0 && <span className="text-[15px] font-semibold">{i.held} held</span>}
                  </div>
                  <div className="flex flex-wrap gap-2">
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
                    className="flex flex-wrap items-end gap-2 border-b border-rule px-4 py-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      send(i.ticket_id, "rejected", note);
                    }}
                  >
                    <label className="min-w-0 flex-1">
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

                <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
                  <section aria-label="AI Reader suggestion" className={`rounded-md border-l-4 px-4 py-3 ${accent}`}>
                    <p className={`text-[12px] font-semibold ${accentText}`}>
                      {i.state === "overruled" ? "AI Reader suggested, overruled" : "AI Reader suggests"}
                    </p>
                    <p className="mt-0.5 text-[16px] leading-snug font-semibold">{i.suggestion.action}</p>
                    <dl className="mt-3 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2">
                      <dt className="text-muted">Why</dt>
                      <dd>{i.suggestion.why}</dd>
                      {i.suggestion.claim && (
                        <>
                          <dt className="text-muted">Customer&apos;s claim</dt>
                          <dd>{i.suggestion.claim}</dd>
                        </>
                      )}
                      {i.suggestion.quote && (
                        <>
                          <dt className="text-muted">In their words</dt>
                          <dd>
                            “{i.suggestion.quote}” <span className="text-muted">{i.suggestion.quoteSource}</span>
                          </dd>
                        </>
                      )}
                      <dt className="text-muted">If you confirm</dt>
                      <dd>{i.suggestion.ifConfirmed}</dd>
                      <dt className="text-muted">If you overrule</dt>
                      <dd>{i.suggestion.ifOverruled}</dd>
                      {i.note && (
                        <>
                          <dt className="text-muted">Reason given</dt>
                          <dd>{i.note}</dd>
                        </>
                      )}
                    </dl>
                  </section>

                  <div className="min-w-0 space-y-3">
                    {i.invoices.length > 0 && (
                      <div className="overflow-x-auto rounded-md border border-rule">
                        <table className="w-full">
                          <caption className="sr-only">Invoices this read is holding</caption>
                          <thead className="bg-bg">
                            <tr>
                              <th className={th}>Invoice held</th>
                              <th className={`${th} text-right`}>Amount</th>
                              <th className={th}>Due</th>
                              <th className={th}>Status</th>
                              <th className={th}>Group</th>
                              <th className={th}>Type</th>
                            </tr>
                          </thead>
                          <tbody>
                            {i.invoices.map((v) => (
                              <tr key={v.id} className="border-t border-rule">
                                <td className={`${td} font-medium`}>{v.id}</td>
                                <td className={`${td} text-right`}>{v.amount}</td>
                                <td className={`${td} whitespace-nowrap`}>{v.due}</td>
                                <td className={`${td} whitespace-nowrap`}>{v.late}</td>
                                <td className={td}>{v.group}</td>
                                <td className={td}>{v.type}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <dl className="grid grid-cols-2 overflow-hidden rounded-md border border-rule sm:grid-cols-3">
                      {i.account.map((a) => (
                        <div key={a.label} className="-mt-px -ml-px border-t border-l border-rule px-3 py-1.5">
                          <dt className="text-[12px] text-muted">{a.label}</dt>
                          <dd className="break-words">{a.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>

                <div className="border-t border-rule px-4 py-3">
                  <h3 className="font-semibold">
                    Ticket history <span className="font-normal text-muted">{i.history.length} from this customer, newest first</span>
                  </h3>
                  <div className="mt-2 overflow-x-auto rounded-md border border-rule">
                    <table className="w-full">
                      <thead className="bg-bg">
                        <tr>
                          <th className={th}>Opened</th>
                          <th className={th}>Ticket</th>
                          <th className={th}>Subject</th>
                          <th className={th}>From</th>
                          <th className={th}>Category</th>
                          <th className={th}>Support replied</th>
                          <th className={th}>Status</th>
                          <th className={th}>AI Reader&apos;s read</th>
                          <th className={th}>
                            <span className="sr-only">Show ticket</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {i.history.map((h) => {
                          const key = `${i.ticket_id}:${h.ticket_id}`;
                          const open = h.flagged ? !closed[key] : Boolean(opened[key]);
                          const toggle = () =>
                            h.flagged ? setClosed({ ...closed, [key]: !closed[key] }) : setOpened({ ...opened, [key]: !opened[key] });
                          return (
                            <Fragment key={h.ticket_id}>
                              <tr className={`border-t border-rule ${h.flagged ? "bg-bg font-medium" : ""}`}>
                                <td className={`${td} whitespace-nowrap`}>{h.opened}</td>
                                <td className={`${td} whitespace-nowrap`}>
                                  {h.ticket_id}
                                  {h.flagged && <span className={`ml-1.5 text-[12px] ${accentText}`}>this read</span>}
                                </td>
                                <td className={td}>{h.subject}</td>
                                <td className={td}>{h.from}</td>
                                <td className={td}>{h.category}</td>
                                <td className={`${td} whitespace-nowrap`}>{h.replied}</td>
                                <td className={`${td} whitespace-nowrap`}>
                                  {h.status}
                                  {h.resolved && <span className="font-normal text-muted"> {h.resolved}</span>}
                                </td>
                                <td className={td}>{h.read}</td>
                                <td className={`${td} whitespace-nowrap`}>
                                  <button onClick={toggle} aria-expanded={open} className="text-accent hover:underline">
                                    {open ? "Hide" : "Read"}
                                  </button>
                                </td>
                              </tr>
                              {open && (
                                <tr className={h.flagged ? "bg-bg" : ""}>
                                  <td colSpan={9} className="px-3 pt-0 pb-3">
                                    <p className="max-w-[80ch] font-normal whitespace-pre-line text-ink/85">{h.body}</p>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-1.5 text-[12px] text-muted">
                    The support export records when support first replied and when a ticket was resolved, not what support wrote.
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
