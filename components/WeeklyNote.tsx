"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** The Monday note for the COO: what it says today, when the last one went, and a button to send it now. */
export function WeeklyNote({ subject, body, lastSent, live, to }: { subject: string; body: string; lastSent: string | null; live: boolean; to: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/weekly", { method: "POST" });
      const out = await res.json();
      if (!out.ok) throw new Error(out.error ?? "The note was not sent.");
      setMessage({ ok: true, text: out.redirected ? "Sent to the test inbox." : "Sent." });
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Weekly note for the COO" className="rounded-lg border border-rule bg-surface text-[13px]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule px-3 py-2">
        <h2 className="text-[15px] font-semibold">Weekly note for the COO</h2>
        <p className="text-muted">
          Goes every Monday with the daily run. {lastSent ? `Last sent ${lastSent}.` : "None sent yet."} {live ? `To ${to ?? "an address not yet set"}.` : "Email is in test mode, so it goes to the test inbox."}
        </p>
        <button onClick={send} disabled={busy} className="ml-auto h-8 rounded-md bg-ink px-3 font-medium text-surface disabled:opacity-50">
          {busy ? "Sending…" : live ? "Send it now" : "Send it now to the test inbox"}
        </button>
        {message && (
          <span role="status" className={message.ok ? "text-muted" : "font-medium text-card"}>
            {message.text}
          </span>
        )}
      </div>
      <details className="px-3 py-2">
        <summary className="cursor-pointer font-medium">What it says today</summary>
        <dl className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          <dt className="text-muted">Subject</dt>
          <dd>{subject}</dd>
          <dt className="text-muted">Message</dt>
          <dd className="font-mono text-[12px] whitespace-pre-wrap">{body}</dd>
        </dl>
      </details>
    </section>
  );
}
