import { Header } from "@/components/Header";
import { dayCount, usd } from "@/lib/format";
import { GROUP_STYLE } from "@/lib/groups";
import { getLatestRun, getStates } from "@/lib/read";
import type { Group, InvoiceState } from "@/lib/types";

export const dynamic = "force-dynamic";

const ORDER: { key: Group; intro: string }[] = [
  { key: "needs_person", intro: "A draft will wait here until someone has read it. Nothing in this section sends on its own." },
  { key: "cash_to_apply", intro: "Money has arrived that could be for these invoices. No reminder goes until it is applied or ruled out." },
  { key: "disputed", intro: "The customer is contesting the invoice. Held until the account manager decides." },
  { key: "on_hold", intro: "The account has a legal, regulator, chargeback or cancellation ticket. Held." },
  { key: "failed_card", intro: "The card was declined. These get a card-update message, not an overdue reminder." },
  { key: "clear_to_chase", intro: "No payment, dispute or complaint found. Reminder follows the policy schedule." },
];

export default async function QueuePage() {
  const run = await getLatestRun();
  const states = run ? await getStates() : [];
  const by = (g: Group) => states.filter((s) => s.grp === g);
  const notDue = by("not_due");

  return (
    <>
      <Header current="queue" asOf={run?.as_of} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pt-10 pb-20">
        <h1 className="font-serif text-4xl tracking-tight">Queue</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Every open invoice, where the tool put it, and why. {notDue.length} more are not due yet and need
          nothing.
        </p>
        <nav aria-label="Sections" className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {ORDER.map(({ key }) => (
            <a key={key} href={`#${key}`} className="inline-flex items-center gap-2 underline-offset-4 hover:underline">
              <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-[2px] ${GROUP_STYLE[key].bg}`} />
              {GROUP_STYLE[key].label} <span className="text-muted">{by(key).length}</span>
            </a>
          ))}
        </nav>

        {ORDER.map(({ key, intro }) => {
          const rows = by(key);
          const total = rows.reduce((a, r) => a + Number(r.detail.amount ?? 0), 0);
          return (
            <section key={key} id={key} className="mt-12 scroll-mt-6">
              <div className={`border-t-4 pt-3 ${GROUP_STYLE[key].text}`} style={{ borderColor: "currentColor" }}>
                <h2 className="text-xl font-semibold tracking-tight text-ink">
                  {GROUP_STYLE[key].label}
                  <span className="ml-3 text-base font-normal text-muted">
                    {rows.length} invoices, {usd(total)}
                  </span>
                </h2>
              </div>
              <p className="mt-1 max-w-2xl text-sm text-muted">{intro}</p>
              {rows.length === 0 ? (
                <p className="mt-4 text-sm text-muted">Nothing here on this run.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[46rem] text-left text-sm">
                    <thead className="text-muted">
                      <tr className="border-b border-rule">
                        <th className="py-2 pr-4 font-normal">Customer</th>
                        <th className="py-2 pr-4 font-normal">Invoice</th>
                        <th className="py-2 pr-4 text-right font-normal">Amount</th>
                        <th className="py-2 pr-4 font-normal">Why it is here</th>
                        <th className="py-2 font-normal">Who has it, and next step</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <Row key={r.invoice_id} r={r} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </main>
    </>
  );
}

function Row({ r }: { r: InvoiceState }) {
  const d = r.detail as Record<string, unknown>;
  return (
    <tr className="border-b border-rule/70 align-top">
      <td className="py-3 pr-4">
        <span className="font-medium">{String(d.customer_name ?? r.customer_id)}</span>
        <span className="block text-muted">
          {String(d.plan ?? "")}
          {r.top_account ? ", top account" : ""}
          {r.escalation && r.grp !== "on_hold" ? ", escalation on file" : ""}
        </span>
      </td>
      <td className="py-3 pr-4 whitespace-nowrap">
        {r.invoice_id}
        <span className="block text-muted">{dayCount(r.days_past_due)}</span>
      </td>
      <td className="py-3 pr-4 text-right font-medium whitespace-nowrap">{usd(Number(d.amount ?? 0))}</td>
      <td className="max-w-md py-3 pr-4">{r.reason}</td>
      <td className="py-3">
        <span className="font-medium">{r.owner}</span>
        <span className="block text-muted">{r.route}</span>
      </td>
    </tr>
  );
}
