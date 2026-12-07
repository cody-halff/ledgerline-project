"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function TimeLog({ today, days, assumed }: { today: string; days: { day: string; label: string; replies: number; chasing: number }[]; assumed: number }) {
  const router = useRouter();
  const existing = days.find((d) => d.day === today);
  const [replies, setReplies] = useState(existing ? String(existing.replies) : "");
  const [chasing, setChasing] = useState(existing ? String(existing.chasing) : "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/timelog", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day: today, replies: Number(replies || 0), chasing: Number(chasing || 0) }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "Not saved.");
      setMessage({ ok: true, text: "Saved." });
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  const logged = days.length;
  const avg = (key: "replies" | "chasing") => (logged ? Math.round(days.reduce((a, d) => a + d[key], 0) / logged) : null);
  const total = logged ? (avg("replies") ?? 0) + (avg("chasing") ?? 0) : null;
  const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
  const td = "px-3 py-2";
  const field = "h-8 w-20 rounded-md border border-rule bg-surface px-2 text-right";

  return (
    <div className="rounded-lg border border-rule bg-surface text-[13px]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="flex flex-wrap items-end gap-3 border-b border-rule px-3 py-2.5"
      >
        <p className="mr-auto self-center font-semibold">Today, logged by the AR Specialist</p>
        <label>
          <span className="block text-[12px] text-muted">Customer replies and calls</span>
          <span className="flex items-center gap-1.5">
            <input inputMode="numeric" value={replies} onChange={(e) => setReplies(e.target.value.replace(/[^0-9]/g, ""))} className={field} /> min
          </span>
        </label>
        <label>
          <span className="block text-[12px] text-muted">Chasing colleagues for an answer</span>
          <span className="flex items-center gap-1.5">
            <input inputMode="numeric" value={chasing} onChange={(e) => setChasing(e.target.value.replace(/[^0-9]/g, ""))} className={field} /> min
          </span>
        </label>
        <button type="submit" disabled={busy || (replies === "" && chasing === "")} className="h-8 rounded-md bg-ink px-3 font-medium text-surface disabled:opacity-50">
          {busy ? "Saving…" : existing ? "Update today" : "Log today"}
        </button>
        {message && (
          <span role="status" className={message.ok ? "self-center text-muted" : "self-center font-medium text-card"}>
            {message.text}
          </span>
        )}
      </form>
      <table className="w-full">
        <thead>
          <tr className="border-b border-rule/70">
            <th className={th}>Measure</th>
            <th className={`${th} text-right`}>Average a day</th>
            <th className={th}>Against the plan</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-rule/70">
            <td className={td}>Customer replies and calls</td>
            <td className={`${td} text-right font-medium`}>{avg("replies") === null ? "No days logged" : `${avg("replies")} min`}</td>
            <td className={`${td} text-muted`}>Not handled by the tool yet</td>
          </tr>
          <tr className="border-b border-rule/70">
            <td className={td}>Chasing colleagues for an answer</td>
            <td className={`${td} text-right font-medium`}>{avg("chasing") === null ? "No days logged" : `${avg("chasing")} min`}</td>
            <td className={`${td} text-muted`}>Should fall toward zero if account managers decide inside the clock</td>
          </tr>
          <tr>
            <td className={`${td} font-medium`}>Both together</td>
            <td className={`${td} text-right font-medium ${total !== null && total > assumed ? "text-card" : ""}`}>{total === null ? "No days logged" : `${total} min`}</td>
            <td className={td}>
              The plan assumes {assumed} minutes a day. {logged ? `${logged} day${logged === 1 ? "" : "s"} logged.` : "Nothing logged yet, so this is still an assumption."}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
