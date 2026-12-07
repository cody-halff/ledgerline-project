"use client";

import { useEffect, useRef, useState } from "react";

/** A box that asks why, and will not go on without an answer. The reason is kept on the record. */
export function ReasonDialog({
  title,
  lead,
  label,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  title: string;
  lead: string;
  label: string;
  confirmLabel: string;
  busy: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  const ready = reason.trim().length >= 5;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-4" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-labelledby="reason-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-lg border border-rule bg-surface p-5 text-[13px] shadow-xl">
        <h2 id="reason-title" className="text-[16px] font-semibold">
          {title}
        </h2>
        <p className="mt-1 text-muted">{lead}</p>
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) onConfirm(reason.trim());
          }}
        >
          <label htmlFor="reason-box" className="font-medium">
            {label}
          </label>
          <textarea
            id="reason-box"
            ref={box}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            maxLength={500}
            className="mt-1 block w-full rounded-md border border-rule bg-surface px-2 py-1.5"
          />
          {error && (
            <p role="alert" className="mt-2 font-medium text-card">
              {error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="h-8 rounded-md border border-rule bg-surface px-3 font-medium">
              Cancel
            </button>
            <button type="submit" disabled={busy || !ready} className="h-8 rounded-md bg-ink px-3 font-medium text-surface disabled:opacity-50">
              {busy ? "Saving…" : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
