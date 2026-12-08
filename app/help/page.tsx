import Link from "next/link";
import { Shell } from "@/components/Shell";
import { RULES } from "@/lib/engine/rules";
import { usd } from "@/lib/format";
import { GROUP_STYLE } from "@/lib/groups";
import { getLatestRun } from "@/lib/read";
import { getSettings } from "@/lib/run";

export const dynamic = "force-dynamic";

const th = "px-3 py-2 text-left text-[12px] font-medium text-muted";
const td = "px-3 py-2 align-top";

function Table({ head, rows }: { head: string[]; rows: (string | React.ReactNode)[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
      <table className="w-full">
        <thead>
          <tr className="border-b border-rule">
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-rule/70 last:border-b-0">
              {r.map((c, j) => (
                <td key={j} className={`${td} ${j === 0 ? "font-medium whitespace-nowrap" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-8 scroll-mt-4">
      <h2 className="mb-2 text-[16px] font-semibold">{title}</h2>
      <div className="space-y-3">{children}</div>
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

const CONTENTS = [
  ["daily", "What happens each day"],
  ["groups", "How an invoice is sorted"],
  ["pages", "The pages and who uses them"],
  ["who", "What the AI does, what code does, what people do"],
  ["safeguards", "What stops a wrong reminder"],
  ["undo", "Reversing something"],
  ["auto", "Turning on automatic sending"],
  ["email", "Going live with email"],
  ["files", "Loading files"],
  ["limits", "What is not built yet"],
];

export default async function HelpPage() {
  const [run, s] = await Promise.all([getLatestRun(), getSettings()]);
  return (
    <Shell run={run} current="help">
      <div className="max-w-5xl text-[13px]">
        <h1 className="text-xl font-semibold tracking-tight">Help</h1>
        <p className="text-muted">How the collections desk works, page by page. Figures in the rules below come from the current settings.</p>
        <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-x-5 gap-y-1">
          {CONTENTS.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-accent hover:underline">
              {label}
            </a>
          ))}
        </nav>

        <Section id="daily" title="What happens each day">
          <p className="max-w-[85ch]">
            Once a day at 5am Central the tool does the steps below without anyone starting it. Pressing Refresh on the overview does the first four at any time.
          </p>
          <Table
            head={["Step", "What the tool does", "What a person then does"]}
            rows={[
              ["1. Read", "The AI Reader reads every support ticket it has not seen, for customers with an open invoice.", "Nothing."],
              ["2. Sort", `Every open invoice is put in one of seven groups, with a written reason, an owner and a next step.`, "Works the To do lists in the sidebar."],
              ["3. Match cash", "Receipts not yet applied are matched to invoices. Any invoice a receipt could be for is held from chasing.", <>Applies or rules out each receipt on <L href="/group/cash_to_apply">Receipts to apply</L>.</>],
              ["4. Brief", "A brief is written for each disputed invoice: the claim, invoice against contract, the credit if the customer is right.", <>The account manager decides on <L href="/disputes">Disputes</L>.</>],
              ["5. Draft", "A reminder is drafted from Ledgerline's own template for each invoice that is clear to chase.", <>Reads, edits and sends on <L href="/reminders">Reminders to send</L>.</>],
              ["6. Send", "Stages switched to automatic are sent, once each reminder has waited a day in the queue. None are automatic to begin with.", "Can take any reminder out before it goes."],
              ["7. Report", "On Mondays, a note goes to the COO: each target, who is holding a dispute, the week's reminders and the overdue balance.", "Nothing. It can also be sent at any time from Against the targets."],
            ]}
          />
        </Section>

        <Section id="groups" title="How an invoice is sorted">
          <p className="max-w-[85ch]">Each invoice is asked these questions in order and stops at the first yes. An invoice that fits two descriptions goes to the earlier one.</p>
          <Table
            head={["Order", "Question", "Group", "Why", "What happens"]}
            rows={RULES.map((r, i) => [String(i + 1), r.question, GROUP_STYLE[r.yes].label, r.why, GROUP_STYLE[r.yes].next])}
          />
          <p className="max-w-[85ch] text-muted">
            A top account is one of the {s.top_account_count} largest by ARR. The reminder schedule is a courtesy note {-s.stage_days.courtesy} days before the due date, then reminders
            at {s.stage_days.first}, {s.stage_days.second} and {s.stage_days.final} days past due.
          </p>
        </Section>

        <Section id="pages" title="The pages and who uses them">
          <Table
            head={["Page", "What it is for", "Mainly used by"]}
            rows={[
              [<L key="o" href="/">Overview</L>, "The overdue balance by group, the trend against the seasonal baseline, the sort rules with counts, and the checks on the last run.", "VP Finance, COO"],
              [<L key="tg" href="/targets">Against the targets</L>, "The COO's targets and conditions, each with where it stands. Where the AR Specialist's hours go, what moves the overdue balance, who is holding a dispute, and the weekly note.", "COO, VP Finance"],
              [<L key="r" href="/reminders">Reminders to send</L>, "Every reminder due today with its draft. Click a row for the invoice, account, contacts and tickets. Also the dunning schedule and the automatic switches.", "AR Specialist"],
              [<L key="d" href="/disputes">Disputes to decide</L>, "One brief per disputed invoice, the decision buttons, and a table of who is holding each one and for how long.", "Account managers, VP Finance, COO"],
              [<L key="c" href="/group/cash_to_apply">Receipts to apply</L>, "Receipts that have arrived but are not applied, with the invoices each could be for.", "AR Specialist, whoever applies cash"],
              [<L key="a" href="/review">AI Reader checks</L>, `Every ticket read that holds ${usd(s.review_threshold)} or more, to confirm or overrule, and a spot check of tickets the reader passed.`, "AR Specialist"],
              ["Invoices by group", "Folded in the sidebar: click to open. One table per group with every invoice in it. Sort, filter, export.", "Anyone"],
              [<L key="w" href="/wrong">What it gets wrong</L>, "Every error and blind spot found on the data room records, with the record it showed up on and whether it is fixed.", "COO, VP Finance"],
              [<L key="s" href="/source">Source data</L>, "The records the tool works from, and where new files are loaded.", "AR Specialist, whoever downloads the bank file"],
              [<L key="t" href="/audit">Audit trail</L>, "Everything the tool or a person did, with when and who.", "VP Finance"],
              [<L key="g" href="/settings">Settings</L>, "The daily run, email delivery, limits and thresholds.", "VP Finance"],
            ]}
          />
        </Section>

        <Section id="who" title="What the AI does, what code does, what people do">
          <Table
            head={["Job", "Done by", "Why"]}
            rows={[
              ["Reading support tickets for disputes, complaints and escalations", "AI", "Free text. Keyword rules missed 7 that the AI found, and cannot tell a customer's own bill from a bill they sent their client."],
              ["Putting the customer's claim into a brief and listing what to check", "AI", "Free text again. It may only use numbers the customer wrote."],
              ["Checking wording a person has edited before it sends", "AI", "Catches a threat, a promise finance cannot make, or a wrong fact."],
              ["Sorting invoices, matching receipts, working out a credit, filling a template", "Code", "Arithmetic and rules must give the same answer every time and be explainable line by line."],
              ["Whether a customer is right in a dispute", "Account manager", "A judgement about the relationship and what was promised."],
              [`Approving a credit above ${usd(s.credit_approval_limit)}`, "VP Finance", "Policy."],
              ["Reading any reminder to a top account, any second or final reminder", "AR Specialist", "The COO's conditions after the last collections tool."],
              ["Editing and approving the failed-card wording", "VP Finance", "Ledgerline has no template for a failed card, so the tool supplies a draft. The VP Finance edits it on the Reminders page and approves it before any goes out. A later edit withdraws the approval."],
              ["Sending each failed-card notice", "AR Specialist", "Never automatic."],
              ["Confirming or overruling the AI on large holds", "AR Specialist", "So the AI's mistakes are caught and counted."],
            ]}
          />
        </Section>

        <Section id="safeguards" title="What stops a wrong reminder">
          <Table
            head={["Rule", "How it works"]}
            rows={[
              ["No reminder to someone who has paid", "Any invoice a waiting receipt could be for is held, even on a weak match. If the bank file is not up to date, nothing sends on its own."],
              ["No sending while a receipt is unexplained", "If a receipt cannot be placed with any customer, someone has paid and the tool does not know who. Nothing sends on its own until a person says who paid, or rules the receipt out, under Receipts to apply."],
              ["No reminder over a dispute or complaint", "The AI Reader's flags hold the invoice. Every hold of size is checked by a person, and tickets it passed are spot-checked."],
              ["No relying on one AI read", "Every ticket is read twice, separately. If the two answers differ, the invoice is held on the more cautious one and a person decides, whatever the amount."],
              ["No chasing the next bill of a disputed charge", "If a customer is disputing an invoice, a later invoice of theirs for exactly the same amount is held with it."],
              ["No unapproved wording", "The four reminders are Ledgerline's own templates. The failed-card notice is the only wording written for the tool. The VP Finance edits and approves it on the Reminders page; until then none can be sent, and any later edit withdraws the approval."],
              ["No dead links to customers", "Live delivery is refused while the pay link is the placeholder from the data room."],
              ["No double chasing", `Nothing sends on its own until earlier reminders have been loaded. No invoice is chased twice within ${s.min_days_between_reminders} days, whatever the stage.`],
              ["Nothing unread to a top account", "Those reminders always go to a person first."],
              ["No threats", "The final notice is always read by a person. Edited wording is checked before it goes."],
              ["Only current contacts", "Contacts marked as having left the firm are skipped."],
              ["A person can stop anything", `An automatic reminder waits ${s.auto_send_wait_hours} hours in the queue before the daily run sends it.`],
            ]}
          />
        </Section>

        <Section id="undo" title="Reversing something">
          <p className="max-w-[85ch]">
            Every action is recorded in the <L href="/audit">audit trail</L> with the time and who took it. Nothing below is permanent.
          </p>
          <Table
            head={["If you", "Reverse it with", "Where"]}
            rows={[
              ["Applied a receipt to the wrong invoice, or ruled one out by mistake", "Undo, under Dealt with", "Receipts to apply"],
              ["Confirmed or overruled an AI read", "Undo check", "AI Reader checks"],
              ["Marked a reminder sent or not to send", "Undo, on the Sent or Not sent tab", "Reminders to send"],
              ["Decided, approved or closed a dispute", "Reopen", "Disputes"],
              ["Changed a setting", "Change it back; both changes are recorded", "Settings"],
            ]}
          />
          <p className="max-w-[85ch] text-muted">An email that has gone out cannot be recalled. Two buttons at the top right are for demonstrations only. Start over clears every decision, send, applied receipt, time entry and setting in a few seconds and keeps what the AI has already read. Reload data room wipes everything and reads every ticket again, which takes about four minutes.</p>
        </Section>

        <Section id="auto" title="Turning on automatic sending">
          <p className="max-w-[85ch]">
            Only the courtesy note and the first reminder can ever send without a person. The switch for each is on the <L href="/reminders">dunning schedule</L> and stays locked until that
            stage has earned it:
          </p>
          <Table
            head={["Must be true", "Now set to"]}
            rows={[
              ["Reminders at that stage read and sent by a person", `${s.auto_min_reviewed_sends} or more`],
              ["Working days since the first of those", `${s.auto_min_working_days} or more`],
              ["Share a person edited before sending", `${s.auto_max_edit_rate_pct}% or less`],
              ["Reminders stopped because the tool missed a payment or a dispute", "None"],
              ["Misses found in the reader spot check", "None"],
              ["Bank file up to date and earlier reminders loaded", "Both"],
            ]}
          />
          <p className="max-w-[85ch] text-muted">The numbers are on the Settings page. The second reminder, the final notice, any top account and any edited wording always go through a person.</p>
        </Section>

        <Section id="email" title="Going live with email">
          <p className="max-w-[85ch]">
            Today the tool is in test mode: every message it sends is redirected to one test inbox, with the intended recipient shown in the subject. To send to customers, four things
            are needed, in this order. The switch in step 4 refuses until the first three are done.
          </p>
          <Table
            head={["Step", "Who", "What to do"]}
            rows={[
              ["1. Verify the sending domain", "IT, with access to Ledgerline's DNS", "In the email service (Resend), add ledgerline.com as a domain and add the SPF and DKIM records it gives you to DNS. Add a DMARC record if there is not one. Wait for the service to show the domain as verified."],
              ["2. Set the sender address", "Whoever manages the hosting (Vercel)", "Add an environment variable EMAIL_FROM, for example \"Ledgerline Billing <ar@ledgerline.com>\", and redeploy. Reminders are then sent as the shared AR mailbox, so replies land where they do today."],
              ["3. Set the real pay link", "Controller", <>On <L href="/settings">Settings</L>, replace the Payment link with the start of Ledgerline&apos;s real pay address. The data room has none, so the one there is a placeholder that leads nowhere.</>],
              ["4. Switch delivery to live", "VP Finance", <>On <L href="/settings">Settings</L>, change Email delivery from Test to Live. The option is refused until steps 2 and 3 are done. The change is recorded.</>],
            ]}
          />
          <p className="max-w-[85ch]">
            <span className="font-semibold">The invoice is not attached.</span> Ledgerline&apos;s own templates point to the pay link and do not attach the invoice, and the tool follows
            them. It also could not attach one today: the data room holds each invoice&apos;s total, not the document or its lines, and a made-up copy of an invoice is worse than
            none. Once QuickBooks is connected the reminder can carry the real PDF.
          </p>
          <p className="max-w-[85ch] text-muted">
            Before step 3: load the reminder history, and ask the Google Workspace admin for read access to the ar@ sent folder so reminders sent by hand are picked up. The contact
            addresses in the data room are fictional, so do not go live against this data.
          </p>
        </Section>

        <Section id="files" title="Loading files">
          <p className="max-w-[85ch]">
            Files are added on <L href="/source">Source data</L>. The tool works out what a file is from its header row, adds new rows and updates existing ones, so loading the same file
            twice does no harm. It then sorts again.
          </p>
          <Table
            head={["File", "How often", "Notes"]}
            rows={[
              ["Bank receipts", "Every working morning", "If the latest receipt date is behind the books date, nothing sends on its own."],
              ["Invoice ledger", "Every working morning", "An invoice marked paid in the tool stays paid even if the ledger export has not caught up."],
              ["Support tickets", "Every working morning", "New tickets are read by the AI Reader straight away."],
              ["Reminders already sent", "Once before the first run, then as needed", "The AR tracker or an export of the ar@ sent folder. Rows with no invoice number are matched on the recipient and hold all that customer's invoices inside the gap."],
              ["Customers, contacts", "When they change", "Contacts marked as having left are skipped as recipients."],
            ]}
          />
          <p className="max-w-[85ch] text-muted">Column layouts follow the data room exports. The live bank, Stripe and UK and Canada account exports will need their columns confirmed before go-live.</p>
        </Section>

        <Section id="limits" title="What is not built yet">
          <Table
            head={["Gap", "What it means today"]}
            rows={[
              ["No logins", "Anyone with the link can use every button. The audit trail names the step taken, not the person signed in."],
              ["No connection to QuickBooks", "Applying cash and reissuing an invoice are recorded here and still have to be keyed into QuickBooks. An export list is provided for cash."],
              ["No connection to the ar@ mailbox", "Reminders sent by hand are only known if a history file is loaded. Customer replies are not read."],
              ["Briefs for accounts on hold", "The Head of Support sees the tickets and the reason, not a prepared brief."],
              ["Invoice lines, taxes and fees", "Finance's records hold invoice totals and contract terms only, so some dispute credits cannot be worked out."],
            ]}
          />
        </Section>
      </div>
    </Shell>
  );
}
