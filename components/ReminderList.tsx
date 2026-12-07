"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";

const STORE = "ledgerline.reminder-edits.v1";
type Saved = Record<string, { subject: string; body: string }>;
function loadSaved(): Saved {
  try {
    return JSON.parse(window.localStorage.getItem(STORE) ?? "{}") as Saved;
  } catch {
    return {};
  }
}
function writeSaved(saved: Saved) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Storage can be unavailable (private windows). The edit then lasts until the page is reloaded.
  }
}
function remember(id: string, value: { subject: string; body: string } | null) {
  const saved = loadSaved();
  if (value) saved[id] = value;
  else delete saved[id];
  writeSaved(saved);
}

type Tone = { ok: boolean; concerns: { quote: string; why: string }[] };

export type ReminderItem = {
  invoice_id: string;
  customer: string;
  amount: string;
  amountText: string;
  due: string;
  late: string;
  stage: string;
  template: string;
  reason: string | null;
  why: string;
  to_name: string | null;
  to_email: string | null;
  left: string | null;
  account: { label: string; value: string }[];
  subject: string;
  body: string;
  caution: string | null;
  placeholderLink: string | null;
  status: "to_send" | "sent" | "skipped" | "waiting" | "awaiting";
  waitingNote: string | null;
  historyWarning: string | null;
  doneAt: string | null;
  edited: boolean;
  /** Its stage is set to automatic and it qualifies, so it goes with the batch unless taken out. */
  auto: boolean;
  how: string | null;
  tickets: { ticket_id: string; opened: string; subject: string; status: string; replied: string; read: string }[];
};

const TABS: { key: ReminderItem["status"]; label: string; empty: string }[] = [
  { key: "to_send", label: "To send", empty: "No reminders are due." },
  { key: "waiting", label: "Inside the gap", empty: "No reminder is waiting on the minimum gap since the last one." },
  { key: "awaiting", label: "Failed cards: wording to approve", empty: "No failed-card notice is waiting for its wording to be approved." },
  { key: "sent", label: "Sent", empty: "Nothing marked as sent yet." },
  { key: "skipped", label: "Not sent", empty: "Nothing has been skipped." },
];

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
const td = "px-3 py-2 align-top";
const btn = "h-8 rounded-md px-3 text-[13px] font-medium disabled:opacity-50";
const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

type Edit = { subject: string; body: string; tone: Tone | null; checkedFor: string | null; opened: boolean };

export function ReminderList({
  items,
  openId,
  canSend,
  sendLabel,
  initialTab,
}: {
  items: ReminderItem[];
  openId: string | null;
  /** The tab to open on when no particular invoice was asked for. */
  initialTab?: ReminderItem["status"];
  /** True when an email service is connected, so the tool can send a draft itself. */
  canSend: boolean;
  sendLabel: string;
}) {
  const router = useRouter();
  const start = items.find((i) => i.invoice_id === openId);
  const [tab, setTab] = useState<ReminderItem["status"]>(start?.status ?? initialTab ?? "to_send");
  const [open, setOpen] = useState<string | null>(start?.invoice_id ?? null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Set when the Email button opened the row, so the message box takes the cursor.
  const [compose, setCompose] = useState<string | null>(null);

  // Bring back edits that were typed but not sent, after the first paint so server and browser agree.
  useEffect(() => {
    const saved = loadSaved();
    const restored: Record<string, Edit> = {};
    for (const i of items) {
      const s = saved[i.invoice_id];
      if (s && i.status === "to_send" && (s.subject !== i.subject || s.body !== i.body)) {
        restored[i.invoice_id] = { subject: s.subject, body: s.body, tone: null, checkedFor: null, opened: false };
      }
    }
    if (Object.keys(restored).length) setEdits((e) => ({ ...restored, ...e }));
    // Only on first load: later changes are written as they are typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const editOf = (i: ReminderItem): Edit => edits[i.invoice_id] ?? { subject: i.subject, body: i.body, tone: null, checkedFor: null, opened: false };
  const patch = (i: ReminderItem, change: Partial<Edit>) => {
    const next = { ...editOf(i), ...change };
    setEdits((e) => ({ ...e, [i.invoice_id]: next }));
    if (change.subject !== undefined || change.body !== undefined) {
      remember(i.invoice_id, next.subject === i.subject && next.body === i.body ? null : { subject: next.subject, body: next.body });
    }
  };

  async function post(payload: Record<string, unknown>) {
    const res = await fetch("/api/reminder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const body = await res.json();
    if (!body.ok) throw new Error(body.error ?? "That did not work.");
    return body;
  }

  function launch(i: ReminderItem, e: Edit) {
    const url = `mailto:${encodeURIComponent(i.to_email ?? "")}?subject=${encodeURIComponent(e.subject)}&body=${encodeURIComponent(e.body.replace(/\r?\n/g, "\r\n"))}`;
    window.location.href = url;
    patch(i, { opened: true });
  }

  /** Edited drafts are checked before they reach the mail program. Unedited template wording goes straight through. */
  async function openInMail(i: ReminderItem, force = false) {
    const e = editOf(i);
    const edited = !same(e.subject, i.subject) || !same(e.body, i.body);
    const text = `${e.subject}\n${e.body}`;
    if (!edited || force || (e.checkedFor === text && e.tone?.ok)) return launch(i, e);
    setBusy(i.invoice_id);
    setError(null);
    try {
      const r = await post({ action: "check", invoice_id: i.invoice_id, subject: e.subject, body: e.body });
      const tone = r.tone as Tone;
      setEdits((all) => ({ ...all, [i.invoice_id]: { ...e, tone, checkedFor: text } }));
      if (tone.ok) launch(i, { ...e, tone, checkedFor: text });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  /** The tool sends the draft itself. An edit that raises concerns comes back here before anything goes. */
  async function sendFromTool(i: ReminderItem, force = false) {
    const e = editOf(i);
    const text = `${e.subject}\n${e.body}`;
    setBusy(i.invoice_id);
    setError(null);
    try {
      const r = await post({ action: "send", invoice_id: i.invoice_id, subject: e.subject, body: e.body, force });
      if (r.sent) {
        remember(i.invoice_id, null);
        setOpen(null);
        router.refresh();
      } else {
        setEdits((all) => ({ ...all, [i.invoice_id]: { ...e, tone: r.tone as Tone, checkedFor: text } }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function mark(i: ReminderItem, action: "sent" | "skipped" | "undo", reason?: string) {
    const e = editOf(i);
    setBusy(i.invoice_id);
    setError(null);
    try {
      await post({ action, invoice_id: i.invoice_id, subject: e.subject, body: e.body, tone: e.tone, reason });
      if (action !== "undo") remember(i.invoice_id, null);
      setOpen(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const shown = items.filter((i) => i.status === tab);

  return (
    <div>
      <div role="tablist" aria-label="Reminders by status" className="flex flex-wrap gap-1 border-b border-rule">
        {TABS.filter((t) => t.key !== "awaiting" || items.some((i) => i.status === "awaiting")).map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${
              tab === t.key ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label} <span className="font-normal text-muted">{items.filter((i) => i.status === t.key).length}</span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-card">
          {error}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted">{TABS.find((t) => t.key === tab)?.empty}</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-rule bg-surface text-[13px]">
          <table className="w-full">
            <thead>
              <tr className="border-b border-rule">
                <th className={th}>Customer</th>
                <th className={th}>Invoice</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>Due</th>
                <th className={th}>Status</th>
                <th className={th}>Reminder</th>
                <th className={th}>To</th>
                {tab !== "to_send" && <th className={th}>{tab === "sent" ? "Sent" : tab === "waiting" || tab === "awaiting" ? "Why it waits" : "Decided"}</th>}
                {tab === "sent" && <th className={th}>Edited</th>}
                {tab === "sent" && <th className={th}>How</th>}
                <th className={th}>
                  <span className="sr-only">Email</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const isOpen = open === i.invoice_id;
                const e = editOf(i);
                const edited = !same(e.subject, i.subject) || !same(e.body, i.body);
                const text = `${e.subject}\n${e.body}`;
                const toneCurrent = e.checkedFor === text ? e.tone : null;
                const whole = `${e.subject} ${e.body}`;
                const checks: { ok: boolean; label: string }[] = [
                  { ok: Boolean(i.to_email), label: i.to_email ? "Going to a current billing contact" : "No current billing contact on file" },
                  { ok: whole.includes(i.invoice_id), label: `Names invoice ${i.invoice_id}` },
                  { ok: whole.includes(i.amountText), label: `States the invoice amount, ${i.amountText}` },
                  { ok: !/\{\{.*?\}\}/.test(whole), label: "No unfilled template fields" },
                ];
                return (
                  <Fragment key={i.invoice_id}>
                    <tr
                      onClick={() => {
                        setCompose(null);
                        setOpen(isOpen ? null : i.invoice_id);
                      }}
                      className={`cursor-pointer border-b border-rule/70 ${isOpen ? "bg-bg" : "hover:bg-bg/50"}`}
                    >
                      <td className={`${td} font-medium`}>
                        <button aria-expanded={isOpen} className="inline-flex items-center gap-1.5 text-left font-medium">
                          <span aria-hidden className={`inline-block text-[10px] text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}>
                            ▶
                          </span>
                          {i.customer}
                        </button>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{i.invoice_id}</td>
                      <td className={`${td} text-right font-medium whitespace-nowrap`}>{i.amount}</td>
                      <td className={`${td} whitespace-nowrap`}>{i.due}</td>
                      <td className={`${td} whitespace-nowrap`}>{i.late}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        {i.stage}
                        {i.auto && i.status === "to_send" && <span className="ml-1.5 text-[12px] font-medium text-cash">Automatic</span>}
                      </td>
                      <td className={td}>{i.to_name ?? <span className="font-medium text-card">No contact</span>}</td>
                      {tab !== "to_send" && <td className={`${td} whitespace-nowrap`}>{tab === "waiting" || tab === "awaiting" ? i.waitingNote : i.doneAt}</td>}
                      {tab === "sent" && <td className={td}>{i.edited ? "Yes" : "No"}</td>}
                      {tab === "sent" && <td className={`${td} whitespace-nowrap`}>{i.how}</td>}
                      <td className={`${td} text-right whitespace-nowrap`}>
                        {i.status === "waiting" || i.status === "awaiting" ? null : i.status === "to_send" ? (
                          <button
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setCompose(i.invoice_id);
                              setOpen(i.invoice_id);
                              requestAnimationFrame(() => document.getElementById(`b-${i.invoice_id}`)?.focus());
                            }}
                            className={`${btn} bg-ink text-surface`}
                          >
                            Email
                          </button>
                        ) : (
                          <button
                            onClick={(ev) => {
                              ev.stopPropagation();
                              mark(i, "undo");
                            }}
                            disabled={busy !== null}
                            className={`${btn} border border-rule bg-surface`}
                          >
                            {busy === i.invoice_id ? "Saving…" : "Undo"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-rule bg-bg">
                        <td colSpan={tab === "sent" ? 11 : tab === "to_send" ? 8 : 9} className="px-3 pt-1 pb-4">
                          <div className="mb-3 rounded-md border border-rule bg-surface">
                            <p className="border-b border-rule px-3 py-2">
                              <span className="font-semibold">Why a reminder is due </span>
                              {i.why}
                            </p>
                            <dl className="grid grid-cols-2 overflow-hidden sm:grid-cols-3 xl:grid-cols-6">
                              {i.account.map((a) => (
                                <div key={a.label} className="-mt-px -ml-px border-t border-l border-rule px-3 py-1.5">
                                  <dt className="text-[12px] text-muted">{a.label}</dt>
                                  <dd className="break-words">{a.value}</dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                          <div className="grid gap-4 xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
                            <div className="rounded-md border border-rule bg-surface p-4">
                              <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
                                <span className="text-muted">To</span>
                                <span>
                                  {i.to_name ? `${i.to_name} <${i.to_email}>` : "No current billing contact on file"}
                                  {i.left && <span className="text-muted"> ({i.left} left the firm and is not copied)</span>}
                                </span>
                                <label htmlFor={`s-${i.invoice_id}`} className="text-muted">
                                  Subject
                                </label>
                                <input
                                  id={`s-${i.invoice_id}`}
                                  value={e.subject}
                                  readOnly={i.status !== "to_send"}
                                  onChange={(ev) => patch(i, { subject: ev.target.value })}
                                  className="h-8 w-full rounded-md border border-rule bg-surface px-2"
                                />
                                <label htmlFor={`b-${i.invoice_id}`} className="self-start pt-1.5 text-muted">
                                  Message
                                </label>
                                <textarea
                                  id={`b-${i.invoice_id}`}
                                  value={e.body}
                                  readOnly={i.status !== "to_send"}
                                  autoFocus={compose === i.invoice_id}
                                  onChange={(ev) => patch(i, { body: ev.target.value })}
                                  rows={Math.min(26, Math.max(16, e.body.split("\n").length + 5))}
                                  className="w-full rounded-md border border-rule bg-surface px-2 py-1.5 leading-relaxed"
                                />
                              </div>
                              {i.status !== "to_send" && (
                                <p className="mt-3 pl-[5.25rem] text-muted">
                                  {i.status === "sent"
                                    ? `Marked sent ${i.doneAt}. This is the wording that went.`
                                    : i.status === "awaiting"
                                      ? "This wording is not a Ledgerline template. It cannot be sent until the VP Finance has edited and approved it, in Failed-card notices above."
                                    : i.status === "waiting"
                                      ? `${i.waitingNote}. This is the draft that will be due then.`
                                      : `Marked not to send ${i.doneAt}.`}
                                </p>
                              )}
                              <div className={`mt-3 flex flex-wrap items-center gap-2 pl-[5.25rem] ${i.status !== "to_send" ? "hidden" : ""}`}>
                                {canSend && (
                                  <button
                                    onClick={() => sendFromTool(i, Boolean(toneCurrent && !toneCurrent.ok))}
                                    disabled={busy !== null || !i.to_email}
                                    className={`${btn} bg-ink text-surface`}
                                  >
                                    {busy === i.invoice_id ? "Sending…" : toneCurrent && !toneCurrent.ok ? "Send anyway" : sendLabel}
                                  </button>
                                )}
                                <button
                                  onClick={() => openInMail(i, Boolean(toneCurrent && !toneCurrent.ok))}
                                  disabled={busy !== null || !i.to_email}
                                  className={`${btn} ${e.opened || canSend ? "border border-rule bg-surface" : "bg-ink text-surface"}`}
                                >
                                  {busy === i.invoice_id ? "Checking your edits…" : toneCurrent && !toneCurrent.ok ? "Open in my email anyway" : "Open in my email"}
                                </button>
                                <button
                                  onClick={() => mark(i, "sent")}
                                  disabled={busy !== null || !i.to_email}
                                  className={`${btn} ${e.opened ? "bg-ink text-surface" : "border border-rule bg-surface"}`}
                                >
                                  Mark sent
                                </button>
                                <button
                                  onClick={async () => {
                                    await navigator.clipboard.writeText(`Subject: ${e.subject}\n\n${e.body}`);
                                    setCopied(i.invoice_id);
                                  }}
                                  className={`${btn} border border-rule bg-surface`}
                                >
                                  {copied === i.invoice_id ? "Copied" : "Copy"}
                                </button>
                                <select
                                  aria-label="Don't send this reminder, and why"
                                  value=""
                                  disabled={busy !== null}
                                  onChange={(ev) => ev.target.value && mark(i, "skipped", ev.target.value)}
                                  className={`${btn} border border-rule bg-surface`}
                                >
                                  <option value="">Don&apos;t send because…</option>
                                  <option value="already_paid">The customer has already paid</option>
                                  <option value="dispute_or_complaint">There is a dispute or complaint</option>
                                  <option value="already_chased">They were chased another way</option>
                                  <option value="customer_asked">The customer asked for time</option>
                                  <option value="other">Another reason</option>
                                </select>
                                {edited && (
                                  <button onClick={() => patch(i, { subject: i.subject, body: i.body, tone: null, checkedFor: null })} className="text-accent hover:underline">
                                    Reset to template
                                  </button>
                                )}
                              </div>
                              <p className={`mt-2 pl-[5.25rem] text-[12px] text-muted ${i.status !== "to_send" ? "hidden" : ""}`}>
                                {canSend
                                  ? "Edits are kept in this browser until the reminder is sent. Send goes through the email service and is recorded here. Open in my email uses your own mail program instead."
                                  : "Edits are kept in this browser until the reminder is sent. Opens your mail program with this wording. You send it from there, then mark it sent here."}
                              </p>
                            </div>

                            <div className="min-w-0 space-y-3">
                              <div className="rounded-md border border-rule bg-surface">
                                <h3 className="border-b border-rule px-3 py-2 font-semibold">Before it goes</h3>
                                <table className="w-full">
                                  <tbody>
                                    <tr className="border-b border-rule/70">
                                      <td className={`${td} w-24 text-muted`}>Wording</td>
                                      <td className={td}>
                                        {i.template}
                                        {edited ? ", edited by you" : ", unchanged"}
                                      </td>
                                    </tr>
                                    {i.reason && (
                                      <tr className="border-b border-rule/70">
                                        <td className={`${td} text-muted`}>Read first</td>
                                        <td className={`${td} font-medium text-person`}>{i.reason}</td>
                                      </tr>
                                    )}
                                    {checks.map((c) => (
                                      <tr key={c.label} className="border-b border-rule/70">
                                        <td className={`${td} font-medium ${c.ok ? "text-cash" : "text-card"}`}>{c.ok ? "Pass" : "Fix"}</td>
                                        <td className={td}>{c.label}</td>
                                      </tr>
                                    ))}
                                    <tr className="border-b border-rule/70 last:border-b-0">
                                      <td className={`${td} font-medium ${!edited ? "text-cash" : toneCurrent ? (toneCurrent.ok ? "text-cash" : "text-card") : "text-hold"}`}>
                                        {!edited ? "Pass" : toneCurrent ? (toneCurrent.ok ? "Pass" : "Look") : "Pending"}
                                      </td>
                                      <td className={td}>
                                        {!edited
                                          ? "Template wording, nothing added"
                                          : toneCurrent
                                            ? toneCurrent.ok
                                              ? "Your edits: no threat, promise or wrong fact found"
                                              : "Your edits: read these before sending"
                                            : "Your edits are checked before the email goes"}
                                        {toneCurrent && !toneCurrent.ok && (
                                          <ul className="mt-1.5 space-y-1.5">
                                            {toneCurrent.concerns.map((c) => (
                                              <li key={c.quote}>
                                                <span className="font-medium">“{c.quote}”</span> {c.why}
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </td>
                                    </tr>
                                    {i.historyWarning && (
                                      <tr className="border-b border-rule/70 last:border-b-0">
                                        <td className={`${td} font-medium text-card`}>Look</td>
                                        <td className={td}>{i.historyWarning}</td>
                                      </tr>
                                    )}
                                    {i.caution && (
                                      <tr className="border-b border-rule/70 last:border-b-0">
                                        <td className={`${td} font-medium text-card`}>Look</td>
                                        <td className={td}>{i.caution}</td>
                                      </tr>
                                    )}
                                    {i.placeholderLink && e.body.includes(i.placeholderLink) && (
                                      <tr>
                                        <td className={`${td} font-medium text-hold`}>Note</td>
                                        <td className={td}>The payment link is a placeholder. The data room has no real payment links.</td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>

                              <div className="rounded-md border border-rule bg-surface">
                                <h3 className="border-b border-rule px-3 py-2 font-semibold">
                                  Support tickets <span className="font-normal text-muted">{i.tickets.length ? "newest first" : "none from this customer"}</span>
                                </h3>
                                {i.tickets.length > 0 && (
                                  <div className="overflow-x-auto">
                                    <table className="w-full">
                                      <thead>
                                        <tr className="border-b border-rule/70">
                                          <th className={th}>Opened</th>
                                          <th className={th}>Subject</th>
                                          <th className={th}>Status</th>
                                          <th className={th}>Support replied</th>
                                          <th className={th}>AI Reader&apos;s read</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {i.tickets.map((t) => (
                                          <tr key={t.ticket_id} className="border-b border-rule/70 last:border-b-0">
                                            <td className={`${td} whitespace-nowrap`}>{t.opened}</td>
                                            <td className={td}>{t.subject}</td>
                                            <td className={td}>{t.status}</td>
                                            <td className={`${td} whitespace-nowrap`}>{t.replied}</td>
                                            <td className={td}>{t.read}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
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
