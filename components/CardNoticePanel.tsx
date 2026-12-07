"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type CardWording = { stage: string; name: string; when: string; subject: string; body: string; edited: boolean; draftSubject: string; draftBody: string };

const CAUTION = /\b(suspend\w*|collections agency|legal action|terminat\w*|final notice)\b/gi;

/**
 * Failed-card notices. Ledgerline has no template for a failed card, so the tool supplies a draft.
 * The VP Finance edits the wording here and approves it; nothing can be sent before that, and any
 * later change withdraws the approval. A person sends each notice; there is no automatic option.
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
  const [text, setText] = useState(() => Object.fromEntries(wording.map((w) => [w.stage, { subject: w.subject, body: w.body }])));
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = wording.some((w) => text[w.stage].subject !== w.subject || text[w.stage].body !== w.body);
  const anyEdited = wording.some((w) => w.edited);
  const cautions = [...new Set(wording.flatMap((w) => [...`${text[w.stage].subject} ${text[w.stage].body}`.matchAll(CAUTION)].map((m) => m[1].toLowerCase())))];

  async function call(action: string, payload: Record<string, unknown> = {}, done?: string) {
    setBusy(action);
    setMessage(null);
    try {
      const res = await fetch("/api/reminder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The change was not saved.");
      if (done) setMessage({ ok: true, text: done });
      router.refresh();
      return true;
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function reset() {
    const ok = await call("reset_card_wording", {}, "Put back to the draft. It needs approving again.");
    if (ok) setText(Object.fromEntries(wording.map((w) => [w.stage, { subject: w.draftSubject, body: w.draftBody }])));
  }

  const field = "w-full rounded-md border border-rule bg-surface px-2.5 py-1.5 text-[13px] leading-relaxed focus:border-ink";
  const btn = "h-8 rounded-md px-3 font-medium disabled:opacity-50";

  return (
    <section id="card-notices" aria-label="Failed-card notices" className="scroll-mt-4 rounded-lg border border-rule bg-surface text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-3 py-2">
        <h2 className="text-[15px] font-semibold">Failed-card notices</h2>
        {writtenOff && <p className="text-muted">{writtenOff}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule/70 px-3 py-2.5">
        <p>
          <span className="font-semibold">{due}</span> due today ({dueAmount}).
        </p>
        <p className={approved ? "font-medium text-cash" : "font-medium text-hold"}>
          {approved ? "Wording approved by the VP Finance. A person sends each one." : "Waiting for the VP Finance to edit and approve the wording. None can be sent until then."}
        </p>
      </div>
      <p className="px-3 pt-2.5 text-muted">
        Ledgerline has no template for a failed card, so the tool supplies this draft. <span className="font-medium text-ink">The VP Finance edits it here, then approves it.</span> Words
        in double braces are filled in for each invoice. These notices are never sent automatically.
      </p>
      <div className="grid gap-4 px-3 py-3 xl:grid-cols-2">
        {wording.map((w) => (
          <div key={w.stage} role="group" aria-labelledby={`wording-${w.stage}`} className="min-w-0 overflow-hidden rounded-md border border-rule bg-bg">
            <div className="border-b border-rule bg-surface px-3 py-2">
              <h3 id={`wording-${w.stage}`} className="font-semibold">
                {w.name}
              </h3>
              <p className="text-[12px] text-muted">{w.when}</p>
            </div>
            <div className="p-3">
            <label className="block">
              <span className="text-[12px] font-medium text-muted">Subject</span>
              <input
                value={text[w.stage].subject}
                onChange={(e) => setText((t) => ({ ...t, [w.stage]: { ...t[w.stage], subject: e.target.value } }))}
                className={`${field} mt-0.5 h-8`}
              />
            </label>
            <label className="mt-2 block">
              <span className="text-[12px] font-medium text-muted">Message</span>
              <textarea
                value={text[w.stage].body}
                onChange={(e) => setText((t) => ({ ...t, [w.stage]: { ...t[w.stage], body: e.target.value } }))}
                rows={w.stage === "card" ? 11 : 14}
                className={`${field} mt-0.5 resize-y`}
              />
            </label>
            <p className="mt-1 text-[12px] text-muted">{w.edited ? "Edited by the VP Finance." : "The tool's draft, not yet edited."}</p>
            </div>
          </div>
        ))}
      </div>
      {cautions.length > 0 && (
        <p className="mx-3 mb-3 rounded-md border border-hold/50 bg-hold/10 px-3 py-2">
          <span className="font-semibold">Check before approving. </span>
          The wording uses {cautions.map((c) => `"${c}"`).join(", ")}. The collections policy says no message may threaten suspension or legal action without the VP Finance&apos;s
          sign-off.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-rule px-3 py-2.5">
        <button onClick={() => call("save_card_wording", { wording: text }, "Wording saved. It needs approving before any notice can go.")} disabled={busy !== null || !dirty} className={`${btn} ${dirty ? "bg-ink text-surface" : "border border-rule bg-surface"}`}>
          {busy === "save_card_wording" ? "Saving…" : "Save the wording"}
        </button>
        {approved ? (
          <button onClick={() => call("withdraw_card_wording")} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
            {busy === "withdraw_card_wording" ? "Saving…" : "Withdraw approval"}
          </button>
        ) : (
          <button
            onClick={() => call("approve_card_wording", {}, "Approved. The notices are now in the To send list.")}
            disabled={busy !== null || dirty}
            title={dirty ? "Save the wording first" : undefined}
            className={`${btn} ${dirty ? "border border-rule bg-surface" : "bg-ink text-surface"}`}
          >
            {busy === "approve_card_wording" ? "Saving…" : "Approve this wording (VP Finance)"}
          </button>
        )}
        {(anyEdited || dirty) && (
          <button onClick={reset} disabled={busy !== null} className="text-accent hover:underline disabled:opacity-50">
            Put back the tool&apos;s draft
          </button>
        )}
        {message && (
          <span role="status" className={message.ok ? "text-muted" : "font-medium text-card"}>
            {message.text}
          </span>
        )}
      </div>
    </section>
  );
}
