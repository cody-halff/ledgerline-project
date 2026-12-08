"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";

export type DisputeItem = {
  invoice_id: string;
  customer: string;
  amount: string;
  amountNumber: number;
  due: string;
  late: string;
  owner: string;
  holder: string;
  top: boolean;
  status: "to_decide" | "to_approve" | "to_reissue" | "corrected" | "stands";
  claim: string;
  position: string;
  asks: string;
  quote: string | null;
  quoteSource: string;
  conflicts: string[];
  toCheck: string[];
  arithmetic: { label: string; value: string }[];
  matches: boolean | null;
  matchLine: string;
  credit: number | null;
  creditText: string;
  correctedText: string;
  creditHow: string;
  /** Set when the customer is billed more often than once a term, so the credit repeats on other invoices. */
  recurring: string | null;
  /** The invoice the ticket actually names, when this one is held as a later invoice for the same amount. */
  carriedFrom: string | null;
  signOff: string;
  limit: number;
  clock: string;
  clockLate: boolean;
  sent: boolean;
  outcome: string | null;
  briefText: string;
  history: { ticket_id: string; opened: string; subject: string; from: string; status: string; replied: string; read: string; body: string; flagged: boolean }[];
};

const TABS: { key: string; label: string; match: (s: DisputeItem["status"]) => boolean; empty: string }[] = [
  { key: "to_decide", label: "To decide", match: (s) => s === "to_decide", empty: "No disputes are waiting for an account manager." },
  { key: "to_approve", label: "VP Finance to approve", match: (s) => s === "to_approve", empty: "No credits are waiting for sign-off." },
  { key: "to_reissue", label: "To reissue", match: (s) => s === "to_reissue", empty: "No corrected invoices are waiting to be issued." },
  { key: "resolved", label: "Resolved", match: (s) => s === "corrected" || s === "stands", empty: "No disputes resolved yet." },
];

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
const td = "px-3 py-2 align-top";
const btn = "h-8 rounded-md px-3 text-[13px] font-medium disabled:opacity-50";
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export function DisputeList({ items, openId, canSend, sendNote }: { items: DisputeItem[]; openId: string | null; canSend: boolean; sendNote: string }) {
  const router = useRouter();
  const start = items.find((i) => i.invoice_id === openId);
  const [tab, setTab] = useState(start ? (TABS.find((t) => t.match(start.status))?.key ?? "to_decide") : "to_decide");
  const [open, setOpen] = useState<string | null>(start?.invoice_id ?? null);
  // After an action the dispute moves to another step. Follow it there instead of leaving an empty spot.
  const [follow, setFollow] = useState<{ id: string; from: DisputeItem["status"] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [credit, setCredit] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [openTicket, setOpenTicket] = useState<Record<string, boolean>>({});

  async function act(i: DisputeItem, payload: Record<string, unknown>) {
    setBusy(i.invoice_id);
    setError(null);
    try {
      const res = await fetch("/api/dispute", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ invoice_id: i.invoice_id, ...payload }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "That did not work.");
      setFollow({ id: i.invoice_id, from: i.status });
      setOpen(i.invoice_id);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const followed = follow ? items.find((i) => i.invoice_id === follow.id) : undefined;
  const moved = followed && follow && followed.status !== follow.from ? followed : undefined;
  const activeTab = moved ? (TABS.find((t) => t.match(moved.status))?.key ?? tab) : tab;
  const current = TABS.find((t) => t.key === activeTab) ?? TABS[0];
  const movedLine = !moved
    ? null
    : moved.status === "to_approve"
      ? `Decided, not resolved yet. The credit is over ${usd(moved.limit)}, so it is now with the VP Finance. Next step: "Approve the credit".`
      : moved.status === "to_reissue"
        ? `Not resolved yet. Next step: issue the corrected invoice in QuickBooks, then press "Corrected invoice issued".`
        : moved.status === "corrected"
          ? "Resolved. The corrected invoice is issued and the old one is off the overdue list."
          : moved.status === "stands"
            ? "Resolved. The invoice stands and goes back to collections."
            : "Back with the account manager to decide.";
  const shown = items.filter((i) => current.match(i.status));

  return (
    <div>
      <div role="tablist" aria-label="Disputes by step" className="flex flex-wrap gap-1 border-b border-rule">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={activeTab === t.key}
            onClick={() => {
              setFollow(null);
              setTab(t.key);
            }}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${activeTab === t.key ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label} <span className="font-normal text-muted">{items.filter((i) => t.match(i.status)).length}</span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-card">
          {error}
        </p>
      )}
      {moved && movedLine && (
        <p role="status" className="mt-3 rounded-md border border-rule bg-surface px-3 py-2 text-[13px]">
          <span className="font-semibold">
            {moved.customer}, {moved.invoice_id}.
          </span>{" "}
          {movedLine}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted">{current.empty}</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-rule bg-surface text-[13px]">
          <table className="w-full">
            <thead>
              <tr className="border-b border-rule">
                <th className={th}>Customer</th>
                <th className={th}>Invoice</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>Status</th>
                <th className={th}>Claim</th>
                <th className={`${th} text-right`}>Credit if right</th>
                <th className={th}>With</th>
                <th className={th}>{activeTab === "resolved" ? "Outcome" : "Clock"}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const isOpen = open === i.invoice_id;
                const creditValue = credit[i.invoice_id] ?? (i.credit !== null ? String(i.credit) : "");
                const creditNumber = Number(creditValue);
                const overLimit = Number.isFinite(creditNumber) && creditNumber > i.limit;
                return (
                  <Fragment key={i.invoice_id}>
                    <tr onClick={() => setOpen(isOpen ? null : i.invoice_id)} className={`cursor-pointer border-b border-rule/70 ${isOpen ? "bg-bg" : "hover:bg-bg/50"}`}>
                      <td className={`${td} font-medium`}>
                        <button aria-expanded={isOpen} className="inline-flex items-center gap-1.5 text-left font-medium">
                          <span aria-hidden className={`inline-block text-[10px] text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}>
                            ▶
                          </span>
                          {i.customer}
                          {i.top && <span className="text-[12px] font-medium text-person">Top account</span>}
                        </button>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{i.invoice_id}</td>
                      <td className={`${td} text-right font-medium whitespace-nowrap`}>{i.amount}</td>
                      <td className={`${td} whitespace-nowrap`}>{i.late}</td>
                      <td className={td}>{i.claim}</td>
                      <td className={`${td} text-right whitespace-nowrap`}>{i.credit !== null ? i.creditText : <span className="text-muted">Not in records</span>}</td>
                      <td className={`${td} whitespace-nowrap`}>{i.holder}</td>
                      <td className={`${td} ${i.clockLate ? "font-medium text-card" : ""}`}>{activeTab === "resolved" ? i.outcome : i.clock}</td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-rule bg-bg">
                        <td colSpan={8} className="px-3 pt-1 pb-4">
                          <div className="grid gap-4 xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
                            <section aria-label="The dispute" className="rounded-md border-l-4 border-dispute bg-dispute/[0.05] px-4 py-3">
                              <p className="text-[12px] font-semibold text-dispute">The dispute, as the AI Reader reads it</p>
                              <p className="mt-0.5 text-[15px] leading-snug font-semibold">{i.position}</p>
                              <dl className="mt-3 grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-2">
                                <dt className="text-muted">They want</dt>
                                <dd>{i.asks}</dd>
                                {i.quote && (
                                  <>
                                    <dt className="text-muted">In their words</dt>
                                    <dd>
                                      “{i.quote}” <span className="text-muted">{i.quoteSource}</span>
                                    </dd>
                                  </>
                                )}
                                {i.conflicts.length > 0 && (
                                  <>
                                    <dt className="text-muted">Does not match the records</dt>
                                    <dd>
                                      <ul className="list-disc space-y-1 pl-4">
                                        {i.conflicts.map((c) => (
                                          <li key={c}>{c}</li>
                                        ))}
                                      </ul>
                                    </dd>
                                  </>
                                )}
                                {i.toCheck.length > 0 && (
                                  <>
                                    <dt className="text-muted">Check before deciding</dt>
                                    <dd>
                                      <ul className="list-disc space-y-1 pl-4">
                                        {i.toCheck.map((c) => (
                                          <li key={c}>{c}</li>
                                        ))}
                                      </ul>
                                    </dd>
                                  </>
                                )}
                              </dl>
                            </section>

                            <div className="min-w-0 space-y-3">
                              <div className="overflow-hidden rounded-md border border-rule bg-surface">
                                <h3 className="border-b border-rule px-3 py-2 font-semibold">Invoice against contract</h3>
                                <table className="w-full">
                                  <tbody>
                                    {i.arithmetic.map((r) => (
                                      <tr key={r.label} className="border-b border-rule/70">
                                        <td className={`${td} text-muted`}>{r.label}</td>
                                        <td className={`${td} text-right`}>{r.value}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                <p className={`px-3 py-2 ${i.matches === false ? "font-medium text-card" : ""}`}>{i.matchLine}</p>
                              </div>
                              <div className="rounded-md border border-rule bg-surface">
                                <h3 className="border-b border-rule px-3 py-2 font-semibold">If the customer is right</h3>
                                <dl className="grid grid-cols-2">
                                  <div className="border-r border-b border-rule px-3 py-1.5">
                                    <dt className="text-[12px] text-muted">Credit</dt>
                                    <dd className="text-[15px] font-semibold">{i.credit !== null ? i.creditText : "Not in records"}</dd>
                                  </div>
                                  <div className="border-b border-rule px-3 py-1.5">
                                    <dt className="text-[12px] text-muted">Corrected invoice</dt>
                                    <dd className="text-[15px] font-semibold">{i.credit !== null ? i.correctedText : "Not in records"}</dd>
                                  </div>
                                </dl>
                                <p className="px-3 py-2">
                                  {i.creditHow} <span className="text-muted">{i.signOff}</span>
                                </p>
                                {i.recurring && (
                                  <p className="border-t border-rule bg-hold/10 px-3 py-2">
                                    <span className="font-semibold">It repeats. </span>
                                    {i.recurring}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="mt-3 rounded-md border border-rule bg-surface px-4 py-3">
                            {i.status === "to_decide" && (
                              <>
                                <div className="flex flex-wrap items-end gap-3">
                                  <p className="mr-auto self-center font-semibold">{i.owner} decides</p>
                                  <label>
                                    <span className="block text-[12px] text-muted">Credit to give</span>
                                    <span className="flex h-8 items-center rounded-md border border-rule bg-surface px-2">
                                      $
                                      <input
                                        inputMode="decimal"
                                        value={creditValue}
                                        onChange={(e) => setCredit({ ...credit, [i.invoice_id]: e.target.value.replace(/[^0-9.]/g, "") })}
                                        className="w-24 bg-transparent pl-1 outline-none"
                                        aria-label="Credit to give in dollars"
                                      />
                                    </span>
                                  </label>
                                  <label className="min-w-[14rem] flex-1">
                                    <span className="block text-[12px] text-muted">Reason, kept on the record</span>
                                    <input
                                      value={note[i.invoice_id] ?? ""}
                                      onChange={(e) => setNote({ ...note, [i.invoice_id]: e.target.value })}
                                      maxLength={600}
                                      className="h-8 w-full rounded-md border border-rule bg-surface px-2"
                                    />
                                  </label>
                                  <button
                                    onClick={() => act(i, { action: "decide", decision: "customer_right", credit: creditNumber, note: note[i.invoice_id] })}
                                    disabled={busy !== null || !(creditNumber > 0)}
                                    className={`${btn} bg-ink text-surface`}
                                  >
                                    Customer is right: correct it
                                  </button>
                                  <button
                                    onClick={() => act(i, { action: "decide", decision: "invoice_stands", note: note[i.invoice_id] })}
                                    disabled={busy !== null}
                                    className={`${btn} border border-rule bg-surface`}
                                  >
                                    Invoice stands
                                  </button>
                                </div>
                                <p className="mt-2 text-muted">
                                  {creditNumber > 0
                                    ? overLimit
                                      ? `A credit of ${usd(creditNumber)} is above the ${usd(i.limit)} limit, so it goes to the VP Finance before the invoice is corrected.`
                                      : `A credit of ${usd(creditNumber)} is within the ${usd(i.limit)} limit, so it goes straight to the AR Specialist to reissue.`
                                    : "Enter a credit to correct the invoice. If the invoice stands, the hold is released and the reminder schedule resumes."}
                                </p>
                                <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-rule pt-3">
                                  <p className={`mr-auto ${i.clockLate ? "font-medium text-card" : ""}`}>{i.clock}</p>
                                  {canSend && (
                                    <button onClick={() => act(i, { action: "send_brief", brief_text: i.briefText })} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                                      {busy === i.invoice_id ? "Working…" : i.sent ? `Send the brief to ${i.owner} again` : `Send the brief to ${i.owner}`}
                                    </button>
                                  )}
                                  <button onClick={() => navigator.clipboard.writeText(i.briefText)} className={`${btn} border border-rule bg-surface`}>
                                    Copy the brief
                                  </button>
                                </div>
                                {canSend && <p className="mt-1.5 text-[12px] text-muted">{sendNote}</p>}
                              </>
                            )}
                            {i.status === "to_approve" && (
                              <div className="flex flex-wrap items-center gap-3">
                                <p className="mr-auto">
                                  <span className="font-semibold">VP Finance to approve. </span>
                                  {i.outcome}
                                </p>
                                <button onClick={() => act(i, { action: "approve" })} disabled={busy !== null} className={`${btn} bg-ink text-surface`}>
                                  Approve the credit
                                </button>
                                <button onClick={() => act(i, { action: "send_back" })} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                                  Send back to {i.owner}
                                </button>
                              </div>
                            )}
                            {i.status === "to_reissue" && (
                              <div className="flex flex-wrap items-center gap-3">
                                <p className="mr-auto">
                                  <span className="font-semibold">AR Specialist to reissue. </span>
                                  {i.outcome} Issue the corrected invoice in QuickBooks, then record it here.
                                </p>
                                <button onClick={() => act(i, { action: "reissued" })} disabled={busy !== null} className={`${btn} bg-ink text-surface`}>
                                  Corrected invoice issued
                                </button>
                                <button onClick={() => act(i, { action: "reopen" })} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                                  Reopen
                                </button>
                              </div>
                            )}
                            {(i.status === "corrected" || i.status === "stands") && (
                              <div className="flex flex-wrap items-center gap-3">
                                <p className="mr-auto">
                                  <span className="font-semibold">Resolved. </span>
                                  {i.outcome}
                                </p>
                                <button onClick={() => act(i, { action: "reopen" })} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                                  Reopen
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="mt-3 rounded-md border border-rule bg-surface">
                            <h3 className="border-b border-rule px-3 py-2 font-semibold">
                              Ticket history <span className="font-normal text-muted">{i.history.length} from this customer, newest first</span>
                            </h3>
                            <div className="overflow-x-auto">
                              <table className="w-full">
                                <thead>
                                  <tr className="border-b border-rule/70">
                                    <th className={th}>Opened</th>
                                    <th className={th}>Ticket</th>
                                    <th className={th}>Subject</th>
                                    <th className={th}>From</th>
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
                                    const key = `${i.invoice_id}:${h.ticket_id}`;
                                    const shownText = openTicket[key] ?? h.flagged;
                                    return (
                                      <Fragment key={h.ticket_id}>
                                        <tr className={`border-b border-rule/70 ${h.flagged ? "font-medium" : ""}`}>
                                          <td className={`${td} whitespace-nowrap`}>{h.opened}</td>
                                          <td className={`${td} whitespace-nowrap`}>
                                            {h.ticket_id}
                                            {h.flagged && <span className="ml-1.5 text-[12px] text-dispute">the dispute</span>}
                                          </td>
                                          <td className={td}>{h.subject}</td>
                                          <td className={td}>{h.from}</td>
                                          <td className={`${td} whitespace-nowrap`}>{h.replied}</td>
                                          <td className={td}>{h.status}</td>
                                          <td className={td}>{h.read}</td>
                                          <td className={`${td} whitespace-nowrap`}>
                                            <button onClick={() => setOpenTicket({ ...openTicket, [key]: !shownText })} aria-expanded={shownText} className="text-accent hover:underline">
                                              {shownText ? "Hide" : "Read"}
                                            </button>
                                          </td>
                                        </tr>
                                        {shownText && (
                                          <tr className="border-b border-rule/70">
                                            <td colSpan={8} className="px-3 pt-0 pb-3">
                                              <p className="max-w-[80ch] whitespace-pre-line text-ink/85">{h.body}</p>
                                            </td>
                                          </tr>
                                        )}
                                      </Fragment>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
