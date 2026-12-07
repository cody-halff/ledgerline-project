"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type CardWording = { name: string; when: string; subject: string; body: string };

/**
 * Failed-card notices. The wording is the tool's own draft, so it is shown in full here and nothing can be
 * sent until the VP Finance approves it. A person sends each one; there is no automatic option.
 */
export function CardNoticePanel({
  approved,
  due,
  dueAmount,
  wording,
  writtenOff,
}: {
  approved: boolean;
  due: number;
  dueAmount: string;
  wording: CardWording[];
  writtenOff: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(action: "approve_card_wording" | "withdraw_card_wording") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reminder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The change was not saved.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Failed-card notices" className="rounded-lg border border-rule bg-surface text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-3 py-2">
        <h2 className="text-[15px] font-semibold">Failed-card notices</h2>
        {writtenOff && <p className="text-muted">{writtenOff}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-3 py-2.5">
        <p>
          <span className="font-semibold">{due}</span> due today ({dueAmount}).
        </p>
        <p className={approved ? "font-medium text-cash" : "font-medium text-hold"}>
          {approved ? "Wording approved by the VP Finance. A person sends each one." : "Wording not approved yet: none can be sent."}
        </p>
        <button
          onClick={() => set(approved ? "withdraw_card_wording" : "approve_card_wording")}
          disabled={busy}
          className={`ml-auto h-8 rounded-md px-3 font-medium disabled:opacity-50 ${approved ? "border border-rule bg-surface" : "bg-ink text-surface"}`}
        >
          {busy ? "Saving…" : approved ? "Withdraw approval" : "Approve this wording (VP Finance)"}
        </button>
      </div>
      {error && (
        <p role="alert" className="px-3 pb-2 font-medium text-card">
          {error}
        </p>
      )}
      <p className="border-t border-rule/70 px-3 py-2 text-muted">
        Ledgerline has no template for a failed card, so this wording was drafted for the tool. It makes no threat and is never sent automatically.
      </p>
      {wording.map((w) => (
        <details key={w.name} className="border-t border-rule/70 px-3 py-2">
          <summary className="cursor-pointer font-medium">
            {w.name} <span className="font-normal text-muted">{w.when}</span>
          </summary>
          <dl className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
            <dt className="text-muted">Subject</dt>
            <dd>{w.subject}</dd>
            <dt className="text-muted">Message</dt>
            <dd className="whitespace-pre-wrap">{w.body}</dd>
          </dl>
        </details>
      ))}
    </section>
  );
}
