"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type SettingField = {
  key: string;
  section: string;
  label: string;
  description: string;
  kind: "number" | "text" | "choice";
  value: string;
  unit?: string;
  options?: { value: string; label: string; disabled?: boolean; why?: string }[];
};

export function SettingsForm({ fields, sections }: { fields: SettingField[]; sections: { name: string; note?: string }[] }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = fields.filter((f) => values[f.key] !== f.value);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const changes = Object.fromEntries(changed.map((f) => [f.key, f.kind === "number" ? Number(values[f.key]) : values[f.key]]));
      const res = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ changes }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The settings were not saved.");
      setMessage({ ok: true, text: `Saved ${changed.length} change${changed.length === 1 ? "" : "s"}. Invoices sorted again.` });
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-5 text-[13px]"
    >
      {sections.map((section) => (
        <section key={section.name} className="rounded-lg border border-rule bg-surface">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-4 py-2.5">
            <h2 className="text-[15px] font-semibold">{section.name}</h2>
            {section.note && <p className="text-muted">{section.note}</p>}
          </div>
          <div className="divide-y divide-rule/70">
            {fields
              .filter((f) => f.section === section.name)
              .map((f) => (
                <div key={f.key} className="grid gap-x-6 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_18rem]">
                  <div>
                    <label htmlFor={`set-${f.key}`} className="font-medium">
                      {f.label}
                    </label>
                    <p className="max-w-[70ch] text-muted">{f.description}</p>
                  </div>
                  <div>
                    {f.kind === "choice" ? (
                      <>
                        <select
                          id={`set-${f.key}`}
                          value={values[f.key]}
                          onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                          className="h-8 w-full rounded-md border border-rule bg-surface px-2"
                        >
                          {f.options?.map((o) => (
                            <option key={o.value} value={o.value} disabled={o.disabled}>
                              {o.label}
                              {o.disabled ? " (locked)" : ""}
                            </option>
                          ))}
                        </select>
                        {f.options
                          ?.filter((o) => o.disabled && o.why)
                          .map((o) => (
                            <p key={o.value} className="mt-1.5 text-[12px] text-hold">
                              {o.label} is locked: {o.why}
                            </p>
                          ))}
                      </>
                    ) : (
                      <span className="flex items-center gap-2">
                        <input
                          id={`set-${f.key}`}
                          inputMode={f.kind === "number" ? "numeric" : undefined}
                          value={values[f.key]}
                          onChange={(e) => setValues({ ...values, [f.key]: f.kind === "number" ? e.target.value.replace(/[^0-9]/g, "") : e.target.value })}
                          className={`h-8 rounded-md border border-rule bg-surface px-2 ${f.kind === "number" ? "w-28 text-right" : "w-full"}`}
                        />
                        {f.unit && <span className="text-muted">{f.unit}</span>}
                      </span>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </section>
      ))}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-rule bg-bg py-3">
        <button type="submit" disabled={busy || changed.length === 0} className="h-8 rounded-md bg-ink px-3 text-[13px] font-medium text-surface disabled:opacity-50">
          {busy ? "Saving…" : changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "No changes"}
        </button>
        {changed.length > 0 && !busy && (
          <button type="button" onClick={() => setValues(Object.fromEntries(fields.map((f) => [f.key, f.value])))} className="text-accent hover:underline">
            Discard
          </button>
        )}
        {message && (
          <p role="status" className={message.ok ? "text-muted" : "font-medium text-card"}>
            {message.text}
          </p>
        )}
      </div>
    </form>
  );
}

/** Starts the daily run now, without waiting for the timer. */
export function RunNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/cron", { method: "POST" });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "The run did not finish.");
      setMessage(
        `Done: ${body.tickets_read ?? 0} tickets read, ${body.briefs_written ?? 0} briefs written, ${
          body.batch_held ? `no reminders sent (${String(body.batch_held).replace(/^Held: /, "")})` : `${body.reminders_sent ?? 0} reminders sent, ${body.reminders_waiting ?? 0} still inside their wait`
        }`,
      );
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button type="button" onClick={go} disabled={busy} className="h-8 rounded-md border border-rule bg-surface px-3 text-[13px] font-medium disabled:opacity-50">
        {busy ? "Running…" : "Run it now"}
      </button>
      {message && (
        <span role="status" className="text-[13px] text-muted">
          {message}
        </span>
      )}
    </span>
  );
}
