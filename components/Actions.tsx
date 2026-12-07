"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

/** A button with a short explanation that appears on hover and on keyboard focus. */
function HintButton({
  hint,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { hint: string }) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <button aria-describedby={id} className={className} {...props} />
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute top-full right-0 z-20 mt-1.5 w-72 rounded-md bg-ink px-3 py-2 text-left text-[12px] leading-snug font-normal text-surface opacity-0 shadow-lg transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {hint}
      </span>
    </span>
  );
}

export function Actions({ hasData }: { hasData: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "run" | "seed">(null);
  const [message, setMessage] = useState<string | null>(null);

  /** Reads any tickets the AI Reader has not seen, then sorts. Repeats while tickets are left to read. */
  async function refreshUntilDone(): Promise<string> {
    let total = 0;
    let readerError: string | null = null;
    for (let i = 0; i < 12; i += 1) {
      const res = await fetch("/api/run", { method: "POST" });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The request failed.");
      total += body.reading?.read ?? 0;
      readerError = body.reading?.error ?? null;
      const remaining = body.reading?.remaining ?? 0;
      if (readerError || remaining <= 0 || (body.reading?.read ?? 0) === 0) break;
      setMessage(`AI Reader has read ${total} tickets, ${remaining} to go…`);
    }
    if (readerError) return `Sorted on the reads already stored. The AI Reader could not run: ${readerError}`;
    return total ? `AI Reader read ${total} tickets. Sorted.` : "No new tickets. Sorted.";
  }

  async function run(kind: "run" | "seed") {
    setBusy(kind);
    setMessage(kind === "seed" ? "Loading the data room…" : null);
    try {
      if (kind === "seed") {
        const res = await fetch("/api/seed", { method: "POST" });
        const body = await res.json();
        if (!body.ok) throw new Error(body.error ?? "The request failed.");
        setMessage("Loaded. AI Reader is reading the tickets…");
      }
      setMessage(await refreshUntilDone());
      router.refresh();
    } catch (e) {
      setMessage(`${kind === "run" ? "The refresh" : "The reload"} did not finish: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  const base = "h-8 rounded-md px-3 text-[13px] font-medium disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {message && (
        <span role="status" className="max-w-md text-[13px] text-muted">
          {message}
        </span>
      )}
      {hasData && (
        <HintButton
          onClick={() => run("run")}
          disabled={busy !== null}
          className={`${base} bg-ink text-surface`}
          hint="Checks for new receipts and support tickets, has the Collections Desk AI Reader read any ticket it has not seen, then sorts every open invoice again. A few seconds when nothing is new."
        >
          {busy === "run" ? "Refreshing…" : "Refresh"}
        </HintButton>
      )}
      <HintButton
        onClick={() => run("seed")}
        disabled={busy !== null}
        className={`${base} ${hasData ? "border border-rule bg-surface" : "bg-ink text-surface"}`}
        hint="For the demo only. Wipes everything, including checks people have made, loads the data room files again and has the AI Reader read every ticket from the start. About two minutes and under $1."
      >
        {busy === "seed" ? "Reloading…" : hasData ? "Reload data room" : "Load the data room"}
      </HintButton>
    </div>
  );
}
