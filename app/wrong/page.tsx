import Link from "next/link";
import { Shell } from "@/components/Shell";
import { getDisputeRows } from "@/lib/disputes";
import { usd } from "@/lib/format";
import { getLatestRun, getStates } from "@/lib/read";

export const dynamic = "force-dynamic";

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted";
const td = "px-3 py-2.5 align-top";

type Case = { what: string; example: React.ReactNode; size: string; status: "Fixed" | "Open" | "By design" | "Unknown"; caught: string };

function Cases({ title, note, cases }: { title: string; note?: string; cases: Case[] }) {
  const tone: Record<Case["status"], string> = { Fixed: "text-cash", Open: "text-card", "By design": "text-ink", Unknown: "text-hold" };
  return (
    <section className="mt-8">
      <h2 className="text-[16px] font-semibold">{title}</h2>
      {note && <p className="mb-2 max-w-[90ch] text-muted">{note}</p>}
      <div className="mt-2 overflow-x-auto rounded-lg border border-rule bg-surface">
        <table className="w-full">
          <thead>
            <tr className="border-b border-rule">
              <th className={`${th} w-[22%]`}>What goes wrong</th>
              <th className={`${th} w-[34%]`}>On the data room records</th>
              <th className={`${th} w-[14%]`}>Size</th>
              <th className={`${th} w-[8%]`}>Status</th>
              <th className={th}>What catches it</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.what} className="border-b border-rule/70 last:border-b-0">
                <td className={`${td} font-medium`}>{c.what}</td>
                <td className={td}>{c.example}</td>
                <td className={td}>{c.size}</td>
                <td className={`${td} font-medium whitespace-nowrap ${tone[c.status]}`}>{c.status}</td>
                <td className={td}>{c.caught}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function L({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-accent hover:underline">
      {children}
    </Link>
  );
}

export default async function WrongPage() {
  const run = await getLatestRun();
  const [rows, states] = run ? await Promise.all([getDisputeRows(), getStates()]) : [[], []];
  const amountOf = new Map(states.map((s) => [s.invoice_id, Number(s.detail.original_amount ?? s.detail.amount ?? 0)]));
  const worked = rows.filter((r) => r.brief?.credit !== null && r.brief?.credit !== undefined);
  const notWorked = rows.filter((r) => r.brief && (r.brief.credit === null || r.brief.credit === undefined));
  const notWorkedAmount = notWorked.reduce((a, r) => a + (amountOf.get(r.invoice_id) ?? 0), 0);
  const conflicting = rows.filter((r) => (r.brief?.record_conflicts ?? []).length > 0).length;
  const review = run?.summary.review;

  return (
    <Shell run={run} current="wrong">
      <div className="text-[13px]">
        <h1 className="text-xl font-semibold tracking-tight">What it gets wrong</h1>
        <p className="max-w-[90ch] text-muted">
          Every error and blind spot found while running the tool on the data room records, with the record it showed up on. Fixed means the cause was changed and the run repeated.
          Open means it still happens. Unknown means it has not been measured.
        </p>

        <Cases
          title="The AI Reader"
          cases={[
            {
              what: "Holds an invoice over a ticket that is not a reason to hold",
              example: (
                <>
                  Mott Strategy asked to close a Singapore sub-account (T880970). The reader called it a cancellation and held INV-26021.
                </>
              ),
              size: "$37,344, 1 of 26 flagged tickets",
              status: "Fixed",
              caught: "The instruction now excludes sub-account closures, and a re-read cleared it. The same kind of error on a new ticket is caught by AI Reader checks, which a person sees for any hold of $5,000 or more.",
            },
            {
              what: "Gives a different answer on a second read",
              example: "The 291 tickets have been read three times. The second read flipped two on whether the ticket is a complaint (T880050, T880617). The third tied a July complaint to an August invoice (next row).",
              size: "2 to 3 of 291 each time",
              status: "Open",
              caught: "Reads are only redone when the instruction changes or the data is reloaded, which limits it. A read that moves an invoice shows up in AI Reader checks or the dispute queue.",
            },
            {
              what: "Ties an old complaint to a newer invoice",
              example: "Drummond Consulting complained of double billing on 2 July (T880019). On one read of three, the reader named INV-25769, issued 24 August and the customer's only open invoice, and it moved from Failed card to Disputed.",
              size: "$658",
              status: "Fixed",
              caught: "The sort now accepts a named invoice only if the customer wrote its number or the invoice existed when they wrote. Found during the audit, on a fresh reload.",
            },
            {
              what: "Passes a ticket it should have flagged",
              example: (
                <>
                  Not measured. <L href="/review">{review?.passAgreed ?? 0} of the passed tickets have been checked</L> by a person and {review?.passMissed ?? 0} misses recorded.
                </>
              ),
              size: "Every passed ticket on an account owing $5,000 or more is listed for checking",
              status: "Unknown",
              caught: "The spot check on AI Reader checks, and a person reading every reminder for the first two weeks. Any miss keeps automatic sending locked.",
            },
            {
              what: "Has not been shown the tickets that fooled the keyword rules",
              example: "The keyword rules wrongly flagged tickets such as one mentioning a \"supervising attorney\" (T880311). Those customers have no open invoice, so the AI never read them.",
              size: "The \"0 rejected\" figure on the overview proves nothing",
              status: "Unknown",
              caught: "Reading every ticket, not only those for customers with an open invoice, would test it. About four times the cost.",
            },
          ]}
        />

        <Cases
          title="The sort"
          cases={[
            {
              what: "Ignored a complaint raised before the invoice was issued",
              example: "Riverside Consulting Group asked where their downgrade credit was eight days before INV-25885 was issued. The reader read it correctly; the sort rule skipped it, and the invoice was queued for a reminder.",
              size: "$17,136",
              status: "Fixed",
              caught: "The rule now looks back 30 days before the issue date.",
            },
            {
              what: "Holds an invoice on a ticket that names no invoice",
              example: (
                <>
                  The other side of that fix. Three invoices are held because the customer has a billing complaint that does not say which invoice:{" "}
                  <L href="/disputes?invoice=INV-26017">Lindqvist Strategy</L>, <L href="/disputes?invoice=INV-25885">Riverside Consulting Group</L> and{" "}
                  <L href="/disputes?invoice=INV-25854">Studio Marsh</L>. The brief for Riverside says the ticket cannot be about that invoice&apos;s contents.
                </>
              ),
              size: "$41,394 across 3 invoices, possibly held for nothing",
              status: "By design",
              caught: "The account manager confirms or releases it. The tool errs toward not chasing.",
            },
            {
              what: "Treats every invoice as never chased",
              example: "The data room has no record of reminders already sent, so the first run would have sent a first reminder to a customer the AR Specialist emailed last week.",
              size: "Every reminder due",
              status: "Fixed",
              caught: "Nothing sends on its own until reminder history is loaded, and no invoice is chased twice inside seven days. How much of the real sent folder can be matched is not known until Monday.",
            },
          ]}
        />

        <Cases
          title="The payment check"
          note="Replayed on 2,559 past receipts, once as the bank lines are and once with names cut off or mistyped, memos blanked and short payments."
          cases={[
            {
              what: "Fails to hold an invoice that has been part-paid",
              example: "On the damaged lines, 7 paid invoices were not held. Each was a half payment from a payer name the tool could not recognise.",
              size: "7 of 2,559 (0.3%). None on clean lines",
              status: "Open",
              caught: "Those customers would be sent a reminder for the full amount. A person reading the reminder is the only catch.",
            },
            {
              what: "Cannot tell which invoice a receipt is for",
              example: (
                <>
                  Kingsway Engineering Group paid $5,100 and has two open invoices for $5,100. <L href="/group/cash_to_apply">Both are held</L>.
                </>
              ),
              size: "2.6% of clean receipts, 22.7% of damaged ones",
              status: "By design",
              caught: "A person picks. The tool never proposed a wrong invoice in either replay.",
            },
          ]}
        />

        <Cases
          title="The dispute briefs"
          cases={[
            {
              what: "Cannot say what the credit should be",
              example: (
                <>
                  A credit could be worked out for {worked.length} of {rows.length} disputes. The other {notWorked.length} turn on a fee, a tax or a plan change, and finance&apos;s records hold
                  invoice totals and contract terms only.
                </>
              ),
              size: `${usd(notWorkedAmount)} of disputed invoices with no figure`,
              status: "Open",
              caught: "The account manager has to get the invoice lines from the billing system. Loading invoice lines would close most of this.",
            },
            {
              what: "Cannot say who is right",
              example: (
                <>
                  In {conflicting} of {rows.length} disputes the customer describes something the records do not show. <L href="/disputes?invoice=INV-25787">Riverside Partners</L> says the
                  invoice shows 62 seats; the contract and the invoice total both say 46.
                </>
              ),
              size: "Every disputed invoice equals its contract",
              status: "By design",
              caught: "The brief lists each mismatch and what to check. The decision is the account manager's.",
            },
            {
              what: "Understates a credit that recurs",
              example: (
                <>
                  <L href="/disputes?invoice=INV-25811">Wexler Media</L> says a 15% discount was agreed for the year. The brief works out 15% of the one monthly invoice in dispute.
                </>
              ),
              size: "$183.60 shown; about $2,200 over the year",
              status: "Open",
              caught: "Nothing. The account manager would have to notice the customer is billed monthly.",
            },
          ]}
        />

        <Cases
          title="Not yet run for real"
          cases={[
            {
              what: "Parts that are built but have not been exercised",
              example: "Loading a file, the daily timer, the automatic batch, the reminder-history import and the gap rule with real history.",
              size: "First timer run is the morning after hand-in",
              status: "Unknown",
              caught: "Each records what it did in the audit trail.",
            },
            {
              what: "The time estimate for replies",
              example: "The plan assumes 25 minutes a day on customer replies and chasing colleagues, half of today. It depends on account managers deciding disputes inside the clock.",
              size: "About half of the remaining hours",
              status: "Unknown",
              caught: "The time log and the pick-up times on the Disputes page, from the first week.",
            },
          ]}
        />
      </div>
    </Shell>
  );
}
