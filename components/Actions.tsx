"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function Actions({ hasData }: { hasData: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "run" | "seed">(null);
  const [message, setMessage] = useState<string | null>(null);

  async function call(kind: "run" | "seed") {
    setBusy(kind);
    setMessage(null);
    try {
      const res = await fetch(kind === "run" ? "/api/run" : "/api/seed", { method: "POST" });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The request failed.");
      setMessage(kind === "run" ? "Sorted again from the current data." : "Data room reloaded and sorted.");
      router.refresh();
    } catch (e) {
      setMessage(`${kind === "run" ? "The sort" : "The reload"} did not finish: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {hasData && (
        <button
          onClick={() => call("run")}
          disabled={busy !== null}
          className="rounded-sm bg-ink px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
        >
          {busy === "run" ? "Sorting…" : "Sort again now"}
        </button>
      )}
      <button
        onClick={() => call("seed")}
        disabled={busy !== null}
        className={
          hasData
            ? "rounded-sm border border-ink/40 px-4 py-2 text-sm font-medium disabled:opacity-50"
            : "rounded-sm bg-ink px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
        }
      >
        {busy === "seed" ? "Loading, about a minute…" : hasData ? "Reload the data room" : "Load the data room"}
      </button>
      {message && (
        <p role="status" className="text-sm text-muted">
          {message}
        </p>
      )}
    </div>
  );
}
