"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { ReasonDialog } from "./ReasonDialog";

export type SpotItem = {
  ticket_id: string;
  customer: string;
  reminder: string;
  amount: string;
  opened: string;
  subject: string;
  from: string;
  status: string;
  body: string;
  read: string;
  state: "to_check" | "agree" | "missed";
  note: string | null;
};

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
const td = "px-3 py-2 align-top";
const btn = "h-7 rounded-md px-2.5 text-[12px] font-medium disabled:opacity-50";

export function SpotCheckList({ items }: { items: SpotItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [missing, setMissing] = useState<string | null>(null);
  const [show, setShow] = useState<SpotItem["state"]>("to_check");

  async function send(ticketId: string, verdict: "agree" | "missed" | "undo", note?: string) {
    setBusy(ticketId);
    setError(null);
    try {
      const res = await fetch("/api/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "pass", ticket_id: ticketId, verdict, note }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The check was not saved.");
      setMissing(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const missed = items.find((i) => i.ticket_id === missing);
  const shown = items.filter((i) => i.state === show);
  const count = (state: SpotItem["state"]) => items.filter((i) => i.state === state).length;

  return (
    <div className="text-[13px]">
      {missed && (
        <ReasonDialog
          title="What did the reader miss?"
          lead={`${missed.customer}, ticket ${missed.ticket_id}. Adding a hold stops the reminder on ${missed.reminder} until someone releases it.`}
          label="What the ticket means for finance. It is kept on the record."
          confirmLabel="Add the hold"
          busy={busy !== null}
          error={error}
          onConfirm={(reason) => send(missed.ticket_id, "missed", reason)}
          onCancel={() => setMissing(null)}
        />
      )}
      <div role="tablist" aria-label="Spot checks by status" className="flex flex-wrap gap-1 border-b border-rule">
        {(
          [
            ["to_check", "To check"],
            ["agree", "Agreed: nothing to hold"],
            ["missed", "Missed by the reader"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={show === key}
            onClick={() => setShow(key)}
            className={`-mb-px border-b-2 px-3 py-2 ${show === key ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {label} <span className="font-normal text-muted">{count(key)}</span>
          </button>
        ))}
      </div>
      {error && !missed && (
        <p role="alert" className="mt-3 font-medium text-card">
          {error}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="mt-4 text-muted">
          {show === "to_check" ? "No passed tickets on accounts about to be chased for this much." : show === "agree" ? "None agreed yet." : "No misses recorded."}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full">
            <thead>
              <tr className="border-b border-rule">
                <th className={th}>Customer</th>
                <th className={th}>About to be chased for</th>
                <th className={th}>Ticket</th>
                <th className={th}>Opened</th>
                <th className={th}>Subject</th>
                <th className={th}>Status</th>
                <th className={th}>Reader&apos;s read</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <Fragment key={i.ticket_id}>
                  <tr className="border-b border-rule/70">
                    <td className={`${td} font-medium`}>{i.customer}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      {i.amount} <span className="text-muted">{i.reminder}</span>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{i.ticket_id}</td>
                    <td className={`${td} whitespace-nowrap`}>{i.opened}</td>
                    <td className={td}>
                      {i.subject}{" "}
                      <button onClick={() => setOpen({ ...open, [i.ticket_id]: !open[i.ticket_id] })} aria-expanded={Boolean(open[i.ticket_id])} className="text-accent hover:underline">
                        {open[i.ticket_id] ? "Hide" : "Read"}
                      </button>
                    </td>
                    <td className={td}>{i.status}</td>
                    <td className={td}>
                      {i.read}
                      {i.note && <span className="block text-muted">Reason: {i.note}</span>}
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>
                      {i.state === "to_check" ? (
                        <span className="inline-flex gap-1.5">
                          <button onClick={() => send(i.ticket_id, "agree")} disabled={busy !== null} className={`${btn} bg-ink text-surface`}>
                            {busy === i.ticket_id ? "Saving…" : "Agree"}
                          </button>
                          <button
                            onClick={() => {
                              setError(null);
                              setMissing(i.ticket_id);
                            }}
                            disabled={busy !== null}
                            aria-haspopup="dialog"
                            className={`${btn} border border-rule bg-surface`}
                          >
                            Reader missed it
                          </button>
                        </span>
                      ) : (
                        <button onClick={() => send(i.ticket_id, "undo")} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                          Undo
                        </button>
                      )}
                    </td>
                  </tr>
                  {open[i.ticket_id] && (
                    <tr className="border-b border-rule/70 bg-bg">
                      <td colSpan={8} className="px-3 py-3">
                        <p className="text-muted">From {i.from}</p>
                        <p className="mt-1 max-w-[80ch] whitespace-pre-line">{i.body}</p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
