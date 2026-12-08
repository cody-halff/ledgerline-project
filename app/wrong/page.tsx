import Link from "next/link";
import { Shell } from "@/components/Shell";
import { getDisputeRows } from "@/lib/disputes";
import { usd } from "@/lib/format";
import { getLatestRun, getStates } from "@/lib/read";

export const dynamic = "force-dynamic";

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted";
const td = "px-3 py-2.5 align-top";

type Status = "Fixed" | "Caught" | "Measured" | "By design" | "Needs their data" | "After go-live";
type Case = { what: string; example: React.ReactNode; size: string; status: Status; caught: React.ReactNode };

const STATUS: { status: Status; means: string }[] = [
  { status: "Fixed", means: "The cause was changed and the run repeated. It no longer happens on these records." },
  { status: "Caught", means: "It can still happen, but it now stops and goes to a person. Nothing is sent on it." },
  { status: "Measured", means: "It was an unknown. It has now been counted on these records." },
  { status: "By design", means: "A deliberate choice, always on the side of not chasing. A person decides." },
  { status: "Needs their data", means: "Cannot be fixed from the data room. It names the record Ledgerline would have to supply." },
  { status: "After go-live", means: "Can only be known once real mail and real days have passed. It names what will show the answer." },
];

function Cases({ title, note, cases }: { title: string; note?: string; cases: Case[] }) {
  const tone: Record<Status, string> = { Fixed: "text-cash", Caught: "text-cash", Measured: "text-cash", "By design": "text-ink", "Needs their data": "text-hold", "After go-live": "text-hold" };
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
              <th className={`${th} w-[9%]`}>Status</th>
              <th className={th}>What was done, or why it cannot be</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.what} className="border-b border-rule/70 last:border-b-0">
                <td className={`${td} font-medium`}>{c.what}</td>
                <td className={td}>{c.example}</td>
                <td className={td}>{c.size}</td>
                <td className={`${td} font-medium ${tone[c.status]}`}>{c.status}</td>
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
  const compare = run?.summary.readComparison;
  const cards = run?.summary.writeoffs;
  const volumes = run?.summary.volumes;
  const failedCards = states.filter((s) => s.grp === "failed_card");
  const carried = states.filter((s) => s.grp === "disputed" && s.detail.carried_from);
  const carriedAmount = carried.reduce((a, s) => a + Number(s.detail.amount ?? 0), 0);

  return (
    <Shell run={run} current="wrong">
      <div className="text-[13px]">
        <h1 className="text-xl font-semibold tracking-tight">What it gets wrong</h1>
        <p className="max-w-[90ch] text-muted">
          Every error and blind spot found while running the tool on the data room records, with the record it showed up on. Nothing is left open: each one is fixed, caught by a
          check, measured, or explained with what it would take.
        </p>
        <div className="mt-3 max-w-[90ch] overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full">
            <caption className="sr-only">What each status means</caption>
            <tbody>
              {STATUS.map((x) => (
                <tr key={x.status} className="border-b border-rule/70 last:border-b-0">
                  <th scope="row" className="w-[11rem] px-3 py-1.5 text-left font-medium">
                    {x.status}
                  </th>
                  <td className="px-3 py-1.5 text-muted">{x.means}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Cases
          title="The AI Reader"
          cases={[
            {
              what: "Holds an invoice over a ticket that is not a reason to hold",
              example: "Mott Strategy asked to close a Singapore sub-account (T880970). The reader called it a cancellation and held INV-26021.",
              size: "$37,344, 1 of 26 flagged tickets",
              status: "Fixed",
              caught: "The instruction now excludes sub-account closures, and a re-read cleared it. The same kind of error on a new ticket is caught by AI Reader checks, which a person sees for any hold of $5,000 or more.",
            },
            {
              what: "Gives a different answer on a second read",
              example: "Three full reads of the same tickets differed on 2 or 3 tickets each time. One of those moved an invoice from Failed card to Disputed (next row).",
              size: review?.readTwice ? `${review.disagreed ?? 0} of ${review.readTwice} tickets on the latest reads` : "2 to 3 of 291 each time",
              status: "Caught",
              caught: (
                <>
                  A language model cannot be made to answer identically every time, so the tool no longer relies on one read. Every ticket is read twice, separately. Where the two
                  answers differ the invoice is held on the more cautious one and the ticket goes to <L href="/review">AI Reader checks</L> whatever the amount:{" "}
                  {review?.disagreedHolding ?? 0} there now. The rest differed only on tickets that hold no invoice.
                </>
              ),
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
              example:
                "All 257 tickets the reader passed were re-read one at a time during the build by a second reviewer: the AI assistant used to build the tool, a different model from the reader, not Ledgerline staff. None should have held an invoice. Three were borderline (T880832 says a subscription was paid twice, T880226 reports two pending card charges, T880877 queries a pro-rated charge). All three are marked solved and predate the customer's open invoice.",
              size: "0 of 257. 3 borderline",
              status: "Measured",
              caught: (
                <>
                  A person at Ledgerline has not yet confirmed this: <L href="/review">{review?.passAgreed ?? 0} passed tickets checked</L>, {review?.passMissed ?? 0} misses recorded. The
                  spot check lists every passed ticket on an account owing $5,000 or more, and any miss keeps automatic sending locked.
                </>
              ),
            },
            {
              what: "Had not been shown the tickets that fool keyword rules",
              example: (
                <>
                  The keyword rules flag 24 tickets. Six belong to customers with nothing open, so the reader never saw them, and its &quot;0 rejected&quot; proved nothing. It now reads
                  those too. {compare ? `It agrees with the rules on ${compare.both.length} and rejects ${compare.ruleOnly.length}${compare.ruleOnly.length ? ` (${compare.ruleOnly.join(", ")})` : ""}.` : ""}{" "}
                  T880311 asks for a PDF &quot;to hand to the supervising attorney&quot;: the rules read that as a legal threat.
                </>
              ),
              size: compare ? `${compare.ruleOnly.length} keyword flags rejected, ${compare.aiOnly.length} holds added that no keyword finds` : "6 tickets",
              status: "Measured",
              caught: "The reader now reads every ticket the keyword rules flag, for any customer, on every run. The comparison is on the overview.",
            },
            {
              what: "Is not asked whether a customer says they have already paid",
              example: "The instruction covers disputes, complaints and escalations. A ticket saying \"we paid this last week\" is not one of those. None of the 257 passed tickets says an open invoice was paid.",
              size: "0 on these records",
              status: "By design",
              caught: "Whether money has arrived is answered from the bank file, not from what a ticket says. The payment check holds any invoice a receipt could be for.",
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
              what: "Chased the next invoice of a charge the customer is disputing",
              example: (
                <>
                  Wexler Media disputes INV-25811 because a 15% discount is missing. Banerjee Petrov Engineers disputes INV-25539 because a cancelled module is still billed. Each has a
                  later invoice for exactly the same amount, and both were queued for a courtesy note. Found while closing this page.
                </>
              ),
              size: carried.length ? `${usd(carriedAmount)} across ${carried.length} invoices` : "$3,876 across 2 invoices",
              status: "Fixed",
              caught: (
                <>
                  A later invoice for the same amount as one the customer is disputing is now held with it and gets its own brief:{" "}
                  {carried.map((c, i) => (
                    <span key={c.invoice_id}>
                      {i > 0 ? ", " : ""}
                      <L href={`/disputes?invoice=${c.invoice_id}`}>{c.invoice_id}</L>
                    </span>
                  ))}
                  .
                </>
              ),
            },
            {
              what: "Did nothing about failed cards",
              example: `Failed cards were grouped with a countdown to write-off and left there. ${cards ? `In the last full year ${usd(cards.lastYear.amount)} was written off on ${cards.lastYear.invoices} card invoices, up from ${usd(cards.yearBefore.amount)} the year before.` : ""} Every write-off in the ledger is a card.`,
              size: `${failedCards.length} open now, ${usd(failedCards.reduce((a, c) => a + Number(c.detail.amount ?? 0), 0))}`,
              status: "Fixed",
              caught: (
                <>
                  A card notice is now drafted from three days after the charge fails, and a last one in the two weeks before write-off. Ledgerline has no template for this, so the
                  wording starts as the tool&apos;s own draft: it makes no threat, the VP Finance edits and approves it on <L href="/reminders?show=cards#card-notices">Reminders</L> before any can be sent, and it is never automatic.
                </>
              ),
            },
            {
              what: "Holds an invoice on a ticket that names no invoice",
              example: (
                <>
                  Three invoices are held because the customer has a billing complaint that does not say which invoice: <L href="/disputes?invoice=INV-26017">Lindqvist Strategy</L>,{" "}
                  <L href="/disputes?invoice=INV-25885">Riverside Consulting Group</L> and <L href="/disputes?invoice=INV-25854">Studio Marsh</L>. The brief for Riverside says the ticket
                  cannot be about that invoice&apos;s contents.
                </>
              ),
              size: "$41,394 across 3 invoices, possibly held for nothing",
              status: "By design",
              caught: "Only the account manager knows which bill the customer meant. They confirm or release it on the Disputes page. The tool errs toward not chasing.",
            },
            {
              what: "Treats every invoice as never chased",
              example: "The data room has no record of reminders already sent, so the first run would have sent a first reminder to a customer the AR Specialist emailed last week.",
              size: "Every reminder due",
              status: "Fixed",
              caught: "Nothing sends on its own until reminder history is loaded, and no invoice is chased twice inside seven days. The import was tested with rows matched by invoice, by recipient and not at all.",
            },
          ]}
        />

        <Cases
          title="The payment check"
          note="Replayed on 2,559 past receipts, once as the bank lines are and once with names cut off or mistyped, memos blanked and short payments."
          cases={[
            {
              what: "Fails to hold an invoice that has been part-paid",
              example: "On the damaged lines, 7 paid invoices were not held. Each was a half payment from a payer the tool could match to no customer at all (a payment service or a person's name).",
              size: "7 of 2,559 (0.3%). None on the bank lines as they are",
              status: "Caught",
              caught: (
                <>
                  A receipt the tool can place with no customer now stops automatic sending and puts a warning on Reminders until a person says who paid (that customer&apos;s invoices are
                  then held) or rules it out, under <L href="/group/cash_to_apply">Receipts to apply</L>. Replayed: all 7 would have stopped the batch. It cannot be fixed outright: a
                  bank line with no usable name and no matching amount does not say who paid.
                </>
              ),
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
              caught: "The bank line does not say, so a person picks. The tool never proposed a wrong invoice in either replay.",
            },
          ]}
        />

        <Cases
          title="The dispute briefs"
          cases={[
            {
              what: "Understated a credit that repeats",
              example: (
                <>
                  <L href="/disputes?invoice=INV-25811">Wexler Media</L> says a 15% discount was agreed at renewal and is billed monthly. The brief worked out 15% of the one invoice in
                  dispute: $183.60.
                </>
              ),
              size: "$183.60 shown; $2,203.20 over the contract term",
              status: "Fixed",
              caught: "Where a customer is billed more often than once a term, the brief now says the credit repeats, gives the total across the term and counts the invoices already issued and paid at that amount.",
            },
            {
              what: "Cannot say what the credit should be",
              example: (
                <>
                  A credit could be worked out for {worked.length} of {rows.length} disputes. The other {notWorked.length} turn on a fee, a tax or a plan change.
                </>
              ),
              size: `${usd(notWorkedAmount)} of disputed invoices with no figure`,
              status: "Needs their data",
              caught: "Finance's records in the data room hold invoice totals and contract terms, not the lines, taxes and fees on each invoice. With an export of invoice lines from the billing system the same code would work these out. Until then the brief says so and the account manager looks the invoice up.",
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
              caught: "Deciding a dispute is the account manager's job, and a credit above the limit is the VP Finance's. The brief lists each mismatch and what to check.",
            },
          ]}
        />

        <Cases
          title="What only real use will show"
          cases={[
            {
              what: "How much of the real sent folder can be matched to invoices",
              example: "The AR Specialist does not always put the invoice number in the subject. The import matches by invoice number, then by recipient or customer, and was tested on made-up rows of each kind.",
              size: "Not known",
              status: "After go-live",
              caught: "The import reports how many rows matched each way the first time the ar@ sent folder is loaded. An unmatched row never releases a reminder: with a customer but no invoice, every open invoice of theirs waits out the gap.",
            },
            {
              what: "The daily timer and live delivery",
              example: "The same daily run started by hand works, and the automatic batch was tested end to end: 15 reminders, all to the test inbox, none twice. The timer fired on its own for the first time at 5am Central on 8 December 2026: it read, sorted and sent nothing, as it should with no stage set to automatic. Sending to real customers needs a sender address on a domain Ledgerline has verified.",
              size: "1 step not yet seen running",
              status: "After go-live",
              caught: "Each run writes what it read, sorted and sent to the audit trail. Live delivery stays refused until the sender address exists.",
            },
            {
              what: "Understated how many reminders stay with a person",
              example: `The plan told the COO about three a week. Counted from the last 12 months of the ledger, second and final reminders and anything to a top account come to ${volumes?.personOnly ?? "about 7"} a week before holds. Disputed and paid invoices are held, so the real figure is lower, but it is nearer her warning level of ten than three.`,
              size: `Up to ${volumes?.personOnly ?? 7} a week`,
              status: "Measured",
              caught: (
                <>
                  The overview counts them over the last seven days and warns at ten. <L href="/targets">Against the targets</L> shows the figure and the weekly note reports it to the COO.
                </>
              ),
            },
            {
              what: "The time estimate for replies",
              example: "The plan assumes 25 minutes a day on customer replies and chasing colleagues, half of today. It depends on account managers deciding disputes inside the clock.",
              size: "About half of the remaining hours",
              status: "After go-live",
              caught: "The time log and the pick-up times on the Disputes page, from the first week.",
            },
            {
              what: "The bank's own export layout",
              example: "The file loader takes the receipts layout in the data room. The raw bank export (date, description, amount, reference, running balance) and the Stripe export have not been seen, so they are refused, not guessed at.",
              size: "2 file layouts",
              status: "Needs their data",
              caught: "One real export of each from the Controller. Adding a layout is a column mapping, not new logic.",
            },
            {
              what: "The pay link in every reminder leads nowhere, and no invoice is attached",
              example: "The data room has no pay address and no invoice documents or lines, only totals. Reminders carry a placeholder link. Ledgerline's templates link to the invoice and do not attach it, so the tool does not attach one either.",
              size: "Every reminder",
              status: "Needs their data",
              caught: "Live delivery is refused until the real pay link is entered in Settings, and a message with a placeholder link or address cannot be sent to a customer at all. Attaching the PDF needs the QuickBooks connection; a made-up copy of an invoice would be worse than none.",
            },
            {
              what: "Anyone with the link can press every button",
              example: "There are no logins. Every action is recorded as \"AR Specialist\" whoever took it.",
              size: "Whole app",
              status: "Needs their data",
              caught: "Sign-in through Ledgerline's Google Workspace, so each action carries a name and the VP Finance's approval is really theirs. It needs their admin to allow it, like the ar@ mailbox.",
            },
          ]}
        />
      </div>
    </Shell>
  );
}
