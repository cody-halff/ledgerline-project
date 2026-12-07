"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type Receipt = {
  payment_id: string;
  received: string;
  payer: string;
  amount: string;
  method: string;
  memo: string;
  match: string;
  status: "to_apply" | "applied" | "ruled_out";
  candidates: { invoice_id: string; customer: string; amount: string; late: string; exact: boolean; proposed: boolean }[];
  appliedTo: string | null;
  decided: string | null;
};

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted whitespace-nowrap";
const td = "px-3 py-2 align-top";
const btn = "h-7 rounded-md px-2.5 text-[12px] font-medium disabled:opacity-50";

export function CashPanel({ receipts, customers }: { receipts: Receipt[]; customers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function act(payload: Record<string, unknown>) {
    setBusy(String(payload.payment_id));
    setError(null);
    try {
      const res = await fetch("/api/payment", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? "That did not work.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function exportList() {
    const applied = receipts.filter((r) => r.status === "applied");
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = [
      ["Receipt", "Received", "Payer", "Amount", "Method", "Apply to invoice", "Decided"].join(","),
      ...applied.map((r) => [r.payment_id, r.received, r.payer, r.amount, r.method, r.appliedTo ?? "", r.decided ?? ""].map(esc).join(",")),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "cash-application-list.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const open = receipts.filter((r) => r.status === "to_apply");
  const done = receipts.filter((r) => r.status !== "to_apply");

  return (
    <section aria-label="Receipts to apply" className="rounded-lg border border-rule bg-surface text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-3 py-2">
        <h2 className="text-[15px] font-semibold">
          Receipts to apply <span className="font-normal text-muted">{open.length}</span>
        </h2>
        <p className="text-muted">Applying marks the invoice paid here. QuickBooks is still the ledger: export the list to key it in.</p>
      </div>
      {error && (
        <p role="alert" className="px-3 pt-2 font-medium text-card">
          {error}
        </p>
      )}
      {open.length === 0 ? (
        <p className="px-3 py-3 text-muted">Every receipt has been dealt with.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-rule/70">
                <th className={th}>Received</th>
                <th className={th}>Payer on the bank line</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>Method</th>
                <th className={th}>Memo</th>
                <th className={th}>How it matched</th>
                <th className={th}>Apply to</th>
                <th className={th}>
                  <span className="sr-only">Rule out</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {open.map((r) => (
                <tr key={r.payment_id} className="border-b border-rule/70 last:border-b-0">
                  <td className={`${td} whitespace-nowrap`}>{r.received}</td>
                  <td className={td}>{r.payer}</td>
                  <td className={`${td} text-right font-medium whitespace-nowrap`}>{r.amount}</td>
                  <td className={td}>{r.method}</td>
                  <td className={td}>{r.memo}</td>
                  <td className={td}>{r.match}</td>
                  <td className={td}>
                    <ul className="space-y-1.5">
                      {r.candidates.map((c) => (
                        <li key={c.invoice_id} className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => act({ action: "apply", payment_id: r.payment_id, invoice_id: c.invoice_id })}
                            disabled={busy !== null || !c.exact}
                            title={c.exact ? undefined : "The amounts differ, so this is applied in QuickBooks"}
                            className={`${btn} ${c.proposed && r.candidates.length === 1 ? "bg-ink text-surface" : "border border-rule bg-surface"}`}
                          >
                            {busy === r.payment_id ? "Applying…" : `Apply to ${c.invoice_id}`}
                          </button>
                          <span className="text-muted">
                            {c.customer}, {c.amount}, {c.late}
                            {c.exact ? "" : ", amount differs"}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {r.candidates.length > 1 && <p className="mt-1.5 text-[12px] text-hold">Fits more than one invoice. Pick one; the others are released.</p>}
                    {r.candidates.length === 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[12px] font-medium text-hold">Nothing sends on its own until this receipt is placed or ruled out.</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="sr-only" htmlFor={`who-${r.payment_id}`}>
                            Customer this receipt came from
                          </label>
                          <select
                            id={`who-${r.payment_id}`}
                            value={chosen[r.payment_id] ?? ""}
                            onChange={(e) => setChosen((c) => ({ ...c, [r.payment_id]: e.target.value }))}
                            className="h-7 max-w-[16rem] rounded-md border border-rule bg-surface px-2 text-[12px]"
                          >
                            <option value="">Who paid?</option>
                            {customers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => act({ action: "place", payment_id: r.payment_id, customer_id: chosen[r.payment_id] })}
                            disabled={busy !== null || !chosen[r.payment_id]}
                            className={`${btn} bg-ink text-surface`}
                          >
                            Hold their invoices
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    <button onClick={() => act({ action: "rule_out", payment_id: r.payment_id })} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                      Not for these invoices
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {done.length > 0 && (
        <div className="border-t border-rule">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <h3 className="font-semibold">
              Dealt with <span className="font-normal text-muted">{done.length}</span>
            </h3>
            <button onClick={exportList} disabled={!done.some((r) => r.status === "applied")} className={`${btn} border border-rule bg-surface`}>
              Export the list for QuickBooks
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <tbody>
                {done.map((r) => (
                  <tr key={r.payment_id} className="border-t border-rule/70">
                    <td className={`${td} whitespace-nowrap`}>{r.received}</td>
                    <td className={td}>{r.payer}</td>
                    <td className={`${td} text-right font-medium whitespace-nowrap`}>{r.amount}</td>
                    <td className={td}>{r.status === "applied" ? `Applied to ${r.appliedTo}` : "Ruled out: not for these invoices"}</td>
                    <td className={`${td} whitespace-nowrap text-muted`}>{r.decided}</td>
                    <td className={`${td} text-right`}>
                      <button onClick={() => act({ action: "undo", payment_id: r.payment_id })} disabled={busy !== null} className={`${btn} border border-rule bg-surface`}>
                        Undo
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
