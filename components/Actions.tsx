"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function Actions({ hasData }: { hasData: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "run" | "seed" | "read">(null);
  const [message, setMessage] = useState<string | null>(null);

  async function call(kind: "run" | "seed") {
    setBusy(kind);
    setMessage(null);
    try {
      const res = await fetch(kind === "run" ? "/api/run" : "/api/seed", { method: "POST" });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The request failed.");
      setMessage(kind === "run" ? "Sorted again." : "Data room reloaded and sorted.");
      router.refresh();
    } catch (e) {
      setMessage(`${kind === "run" ? "The sort" : "The reload"} did not finish: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  async function readTickets() {
    setBusy("read");
    setMessage("Reading tickets…");
    try {
      let total = 0;
      for (let i = 0; i < 12; i += 1) {
        const res = await fetch("/api/read-tickets", { method: "POST" });
        const body = await res.json();
        if (!body.ok) throw new Error(body.error ?? "The request failed.");
        total += body.read;
        if (body.remaining <= 0 || body.read === 0) break;
        setMessage(`Read ${total} tickets, ${body.remaining} to go…`);
      }
      const run = await fetch("/api/run", { method: "POST" });
      const runBody = await run.json();
      if (!runBody.ok) throw new Error(runBody.error ?? "The sort failed.");
      setMessage(total ? `AI read ${total} tickets. Sorted again.` : "Every ticket was already read. Sorted again.");
      router.refresh();
    } catch (e) {
      setMessage(`Ticket reading did not finish: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  const base = "h-8 rounded-md px-3 text-[13px] font-medium disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {message && (
        <span role="status" className="text-[13px] text-muted">
          {message}
        </span>
      )}
      {hasData && (
        <button onClick={() => call("run")} disabled={busy !== null} className={`${base} bg-ink text-surface`}>
          {busy === "run" ? "Sorting…" : "Sort again"}
        </button>
      )}
      {hasData && (
        <button onClick={readTickets} disabled={busy !== null} className={`${base} border border-rule bg-surface`}>
          {busy === "read" ? "Reading…" : "Read tickets with AI"}
        </button>
      )}
      <button
        onClick={() => call("seed")}
        disabled={busy !== null}
        className={`${base} ${hasData ? "border border-rule bg-surface" : "bg-ink text-surface"}`}
      >
        {busy === "seed" ? "Loading, about a minute…" : hasData ? "Reload data room" : "Load the data room"}
      </button>
    </div>
  );
}
