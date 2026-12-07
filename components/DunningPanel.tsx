"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type DunningStage = {
  key: string;
  label: string;
  when: string;
  template: string;
  due: number;
  canAuto: boolean;
  auto: boolean;
  locked: string | null;
  /** Under full review so far: how many sent, how many edited first. */
  reviewed: number;
  edited: string;
  ready: boolean;
  unmet: string[];
};

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
const td = "px-3 py-2 align-top";

export function DunningPanel({
  stages,
  email,
  queued,
  blocked,
  waitHours,
}: {
  stages: DunningStage[];
  email: { connected: boolean; live: boolean; inbox: string | null };
  queued: number;
  blocked: string | null;
  waitHours: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function toggle(stage: DunningStage) {
    setBusy(stage.key);
    setMessage(null);
    try {
      const next = stages.filter((s) => (s.key === stage.key ? !s.auto : s.auto)).map((s) => s.key);
      const res = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ auto_send_stages: next }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The change was not saved.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function sendBatch() {
    setBusy("batch");
    setMessage(null);
    try {
      const res = await fetch("/api/reminder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "send_batch" }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The batch did not send.");
      setMessage(
        `Sent ${body.sent} of ${body.queued}${email.live ? "" : " to the test inbox"}.${body.stopped ? ` Stopped: ${body.stopped}` : ""}`,
      );
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const anyAuto = stages.some((s) => s.auto);
  const service = !email.connected
    ? "No email service connected. Drafts open in your own mail program, and automatic sending cannot run."
    : email.live
      ? "Email service connected and LIVE. Messages go to customers."
      : `Email service connected in test mode. Every message goes to ${email.inbox ?? "the test inbox"}, never to a customer.`;

  return (
    <section aria-label="Dunning schedule" className="rounded-lg border border-rule bg-surface text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-3 py-2">
        <h2 className="text-[15px] font-semibold">Dunning schedule</h2>
        <p className={email.connected ? "text-muted" : "font-medium text-hold"}>{service}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-rule/70">
              <th className={th}>Reminder</th>
              <th className={th}>When</th>
              <th className={th}>Wording</th>
              <th className={`${th} text-right`}>Due today</th>
              <th className={`${th} text-right`}>Reviewed sends</th>
              <th className={`${th} text-right`}>Edited first</th>
              <th className={th}>Sending</th>
              <th className={th}>
                <span className="sr-only">Change</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => (
              <tr key={s.key} className="border-b border-rule/70 last:border-b-0">
                <td className={`${td} font-medium`}>{s.label}</td>
                <td className={td}>{s.when}</td>
                <td className={td}>{s.template}</td>
                <td className={`${td} text-right`}>{s.due}</td>
                <td className={`${td} text-right`}>{s.reviewed}</td>
                <td className={`${td} text-right`}>{s.edited}</td>
                <td className={td}>
                  {s.canAuto ? (
                    s.auto ? (
                      <span className="font-medium text-cash">Automatic</span>
                    ) : (
                      <>
                        Reviewed by a person
                        {!s.ready && <span className="block text-[12px] text-muted">Automatic is locked: {s.unmet.join("; ")}</span>}
                      </>
                    )
                  ) : (
                    <>
                      Always reviewed <span className="text-muted">{s.locked}</span>
                    </>
                  )}
                </td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  {s.canAuto && (
                    <button
                      role="switch"
                      aria-checked={s.auto}
                      aria-label={`Send the ${s.label.toLowerCase()} automatically`}
                      onClick={() => toggle(s)}
                      disabled={busy !== null || (!s.auto && !s.ready)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-50 ${s.auto ? "bg-cash" : "bg-faint"}`}
                    >
                      <span className={`inline-block h-4 w-4 rounded-full bg-surface transition-transform ${s.auto ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            <tr>
              <td className={`${td} font-medium`}>Any reminder to a top-50 account</td>
              <td className={td}>Any stage</td>
              <td className={td}>Same templates</td>
              <td className={td} colSpan={3} />
              <td className={td} colSpan={2}>
                Always reviewed <span className="text-muted">COO&apos;s condition</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {(anyAuto || message) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-3 py-2.5">
          <p>
            {anyAuto && (
              <>
                <span className="font-semibold">{queued} queued to send automatically.</span>{" "}
                <span className="text-muted">
                  Template wording only, no hold, not a top account, current contact. The daily run sends each one after it has waited {waitHours} hours in
                  the queue; take one out before then with Don&apos;t send. The button sends them all now.
                </span>
              </>
            )}
            {message && (
              <span role="status" className="ml-1 font-medium">
                {message}
              </span>
            )}
            {anyAuto && blocked && <span className="ml-1 font-medium text-card">{blocked}</span>}
          </p>
          {anyAuto && (
            <button
              onClick={sendBatch}
              disabled={busy !== null || queued === 0 || Boolean(blocked)}
              className="h-8 rounded-md bg-ink px-3 text-[13px] font-medium text-surface disabled:opacity-50"
            >
              {busy === "batch" ? "Sending…" : `Send the automatic batch (${queued})`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
