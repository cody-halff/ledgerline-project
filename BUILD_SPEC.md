# Ledgerline collections desk: build spec

Scaleworks AI Operator Challenge. Process chosen: FIN-1 (collections and payment reminders), with the parts of FIN-2 (cash application) and dispute handling that decide who should be chased at all.

Status: draft 6. Core scope cut down, group order fixed, backtest stress-tested, and unreviewed sending switched off to start, all after Cody's review. Stack confirmed from the repository: Next.js 16, React 19, Tailwind 4, TypeScript, deployed from `main`.

## 0. As built at hand-in

Sections 1 to 14 are the design as first written. This section says where the build ended up. The app's
Help page is the current description of how it works; `AUDIT.md` is the test record.

| Spec step | Built | Notes |
|---|---|---|
| 1. Sort every open invoice | Yes | Seven groups. Two rules added after running on the records: a complaint up to 30 days before the invoice counts, and a later invoice for the same amount as a disputed one is held with it. |
| 2. Draft reminders | Yes | Ledgerline's four templates filled by code. Edited in the app, with an AI check on edits only. Sent from the tool (test inbox) or from the person's own mail. |
| 3. Briefs | Disputes only | Brief with contract arithmetic, a credit where the customer's own numbers allow, and whether it repeats across the term. Briefs for accounts on hold are not built. |
| 4. The AR Specialist's queue | Yes | Reminders to send, Disputes to decide, Receipts to apply, AI Reader checks. |
| 5. Status page | Yes | Overview, with thirteen months of overdue history and the checks on each run. |

Added beyond the spec:

| Addition | Why |
|---|---|
| AI Reader checks and spot check | A person reviews any AI hold of $5,000 or more and samples what it passed. Overruled reads become examples for the reader. |
| Second read | The reader is not repeatable, so every ticket is read twice and a disagreement goes to a person. |
| Automatic sending with a readiness lock | Courtesy note and first reminder only, after 30 reviewed sends, 10 working days and no misses. |
| Reminder history and the seven-day gap | The data room has no record of reminders already sent. Nothing sends on its own until history is loaded. |
| Unplaced receipt stop | A receipt the tool can match to no customer stops automatic sending until a person places it. |
| Cash application | Apply, pick between invoices, rule out, place with a customer, undo, export for QuickBooks. |
| Dispute workflow | Decide, VP Finance approval above the limit, reissue, reopen, three-day clock, who is holding each one. |
| File loading | Six file kinds recognised by their columns. |
| Daily run on a timer | 5am Central. |
| Failed-card notices | $71,995 was written off on 47 card invoices in the last full year and nothing followed them up. Draft wording, approved by the VP Finance, sent by a person. |
| Against the targets, and a weekly note to the COO | Each target with where it stands, the hours model from 12 months of ledger volumes, what moves the overdue balance. |
| Against the targets: hours chart | Today, the first two weeks, and after: 16 hours a week to 3.5, then 3.3. |
| Audit trail, Settings, Help, What it gets wrong | Every action recorded and reversible; every limit stated. |
| Start over | For demonstrations. Clears every decision, send, applied receipt, time entry and setting in seconds and keeps what the AI has read, so the figures do not shift. |

Not built: logins, QuickBooks and ar@ mailbox connections, reading customer replies, attaching
invoice PDFs.

The hours estimate in section 13 is superseded by the Against the targets page: 16 hours a week to
about 3.3, with up to 7.1 reminders a week (not three) staying with a person before holds.

## 1. Why this process

Headline for the demo and the status page: a tool working from QuickBooks status alone would have sent 120 reminders for already-paid invoices in the last 12 months. The payment check here, backtested on 2,559 receipts, sent none.

- The board calls cash collection the main risk; the company runs at break-even with $2.99M cash.
- Overdue receivables at 31 Oct 2026: $633,245 across 54 invoices and 51 customers.
- Most of that is not a chasing problem:

| Group | Invoices | Amount | Share | What it needs |
|---|---|---|---|---|
| Disputed in a support ticket, customer withholding | 13 | $305,124 | 48% | A decision and a corrected invoice |
| Cash to apply: money has arrived | 6 | $83,448 | 13% | Applying the payment |
| Clear to chase | 17 | $180,662 | 29% | A reminder |
| Needs a person | 1 | $43,680 | 7% | A reminder a person has read |
| Failed card | 15 | $13,191 | 2% | A card-update sequence |
| On hold: escalation on the account | 2 | $7,140 | 1% | Head of Support and the account manager |

These are the tool's own counts and they add up to the 54 invoices and $633,245. Each invoice is in exactly one group (order in section 3). Two notes on reading them against earlier figures: 14 invoices are disputed, but one belongs to a customer who has also sent a termination notice, so it sits under On hold; and 5 receipts worth $78,348 match overdue invoices, but one $5,100 receipt fits two invoices, so both are held until someone picks.

- Finance cannot see Zendesk, so disputes are discovered when Priya chases. Nobody owns the correction once support marks the ticket solved.

## 2. Targets (from Maya Lindqvist, COO)

- Priya's collections time: about 16 hours a week down to under 5 within a quarter.
- Overdue balance: down by a third (about $211K) within two quarters.
- Shape: most of the job automated, with a clear route for exceptions.

Maya's breakdown of the 16 hours: about 5 working out who to chase, about 4 writing reminders, 6 to 7 on replies, dispute chasing, calls and notes.

## 3. What the tool does

One daily run over the receivables ledger, ending in one queue for Priya.

### Step 1: sort every open invoice

Rules first, AI only where text has to be read. Each invoice gets exactly one group and a plain-language reason.

When an invoice fits more than one description, the first match in this order wins: already paid (cash to apply), on hold, disputed, failed card, not yet due, needs a person, clear to chase. So a top-50 account that has already paid shows as cash to apply, and a disputed invoice on an account with a legal or cancellation ticket shows as on hold. Without a fixed order the counts could not be reproduced.

| Group | How it is detected | Route |
|---|---|---|
| Already paid | Unapplied payment matches on invoice number in memo, or payer name plus amount | High-confidence match: propose applying. More than one candidate invoice: Priya picks |
| Disputed | AI reads the customer's tickets since the invoice date: is the customer contesting this invoice or withholding payment? | Hold all reminders. Build a dispute packet |
| On hold | Ticket mentions legal action, a regulator, a chargeback or cancellation | Hold all reminders. Build a hold brief. Flag to Head of Support and the account manager |
| Failed card | Invoice status is payment_failed | Card-update sequence, not the overdue templates. Warn before the 150-day automatic write-off |
| Needs a person | Top-50 account by ARR, 45-day stage, over 90 days, or billing contact has left the firm | Priya or Dana, with a draft prepared |
| Clear to chase | Everything else that is past due or within 5 days of due | Draft the reminder for the policy stage |

### Step 2: draft reminders

- Stage from the collections policy: courtesy at 5 days before due, then 7, 21 and 45 days past due.
- AI writes the email in Priya's tone, personalised from the account record. Amounts, invoice numbers, dates and the recipient come from the data, never from the model.
- A code check runs on every draft before it reaches the queue (section 5).

### Step 3: account briefs for disputes and holds

One brief format, used for every invoice the tool will not chase on its own. It catches the reader up in under a minute.

Common to every brief:

- The account: plan, ARR, renewal date, account manager, billing contact, whether it is a top-50 account.
- The money: every open invoice, days past due, payment history, any unapplied payment.
- The story: the relevant tickets in date order, each summarised in one line, with the original text one click away.
- Why reminders are held, who owns the next step, and how long it has been waiting.

Added for a dispute: the customer's claim in one line, the invoice set against the contract (plan, seats, price, term), what the corrected invoice and credit would be if the claim is accepted, and who must approve.

Added for a hold: what triggered it (legal, regulator, chargeback, cancellation), the exact sentence that triggered it, and what has to happen before chasing can resume.

Reminders stay held until the owner records a decision.

Getting a dispute corrected and paid, not only parked:

1. The dispute is caught the day the ticket arrives, not when finance chases.
2. The brief goes to the account manager with a proposed correction and a decision clock (default 3 working days, a setting). A stalled decision escalates to Dana.
3. A credit above the approval limit goes to Dana.
4. On approval the tool prepares the corrected invoice or credit note for Priya to post in QuickBooks and Stripe. The tool does not write to either system.
5. The corrected invoice goes to the customer with a payment link and the normal reminder schedule restarts from its new due date.
6. Every dispute shows its age and its owner on the status page.

Where the 14 current disputes stand: raised a median of 45 days after the invoice was issued (two weeks past due), open a median of 33 days since, 11 marked solved in Zendesk, none corrected.

### Step 4: Priya's queue

Six sections: approve and send, needs you, disputes awaiting a decision, on hold, cash to apply, failed cards. Every item shows why it is there.

### Step 5: status page

A page for the whole team, not only Priya.

- Live count and dollar total of invoices in each group, and the share of the overdue balance each represents.
- A flow diagram of the process: every sorting rule as a step, with the number of invoices that took each path. Clicking a step lists those invoices.
- The diagram is drawn from the same rule definitions the engine runs, so it cannot drift from what the tool does.
- The settings that shape the process, shown and editable in one place: reminder stage days, the top-account cut-off, the credit approval limit, which stages send without review, the write-off warning window.
- A run log: what the last run did without a person and what it sent to someone.

## 4. AI and person

| Work | Who | Why |
|---|---|---|
| Building the list, matching payments, staging reminders | Tool (rules) | Deterministic and checkable |
| Reading tickets to spot disputes and sensitive language | Tool (AI) | Free text, uninformative subject lines, mis-tagged categories |
| Drafting reminders and dispute summaries | Tool (AI) | Tone matters; Priya spends 4 hours a week on it |
| Sending to top-50 accounts | Person reads first | Collections policy |
| Any suspension or legal wording | Dana signs off | Collections policy |
| Deciding a dispute, approving a credit | Account manager or Dana | The ledger cannot say who is right: all 14 disputed invoices match the contract |
| Payment plans, phone calls | Priya, Dana | Judgment and relationship |
| Choosing between ambiguous payment matches | Priya | Wrong match hides a real debt |

## 5. Guardrails enforced in code

1. No reminder to a customer with a disputed invoice, an open complaint or an open escalation.
2. No reminder for an invoice with a possible matching payment in the bank or Stripe feed, applied or not. The bar to hold is low: any open invoice of the same customer, or, only when the payer cannot be recognised, an invoice for the same amount due within a date window (30 days before to 150 days after the due date). The bar to apply cash is high: one invoice, found by invoice number or by customer plus exact amount. The tool counts how many invoices each receipt holds. The check runs again at the moment of sending, not only when the draft is made.
3. Nothing sends to a top-50 account without a person's approval.
4. No threat of suspension, collections agency or legal action unless Dana has approved that message. The current 45-day template breaks this rule and is replaced. A second AI read flags any draft that reads like a threat, whatever words it uses, and routes it to a person.
5. Recipient must be an active billing contact. Contacts marked as having left the firm are never used.
6. The account manager is notified before finance contacts one of their accounts.
7. Every send, hold and decision is logged with its reason.
8. Nothing sends unreviewed to begin with. For the first two weeks Priya approves every reminder. Courtesy and 7-day reminders to accounts outside the top 50 can be switched to send on their own once her edit rate on drafts is low; the tool records every edit so that rate is a number, not an impression.
9. Every reminder shows why it is going out (stage, checks passed, what was looked at), and Priya can stop or edit it herself before it sends.
10. Every reminder tells the customer to reply if they have already paid, and such a reply puts the invoice on hold automatically. This covers payments still in transit that no feed can see.
11. An "I've paid" hold expires. Defaults, both settings: 5 working days for wire and ACH, 10 for cheque. The automatic reply asks for the payment date, amount and reference. If no matching receipt has arrived by expiry, the invoice returns to Priya with the customer's reply attached. Each invoice gets one such hold; a second claim goes straight to Priya.
12. No fresh bank file, no reminders to wire, ACH or cheque payers. The tool never sends on yesterday's receipts. If the day's file has not been uploaded by a set hour, it holds those sends, tells Priya and Dana, and releases them after re-checking once anyone in finance uploads the file. Sorting, briefs, dispute routing and drafting carry on.

## 6. Data

Loaded from the data room exports as of 31 Oct 2026:

- `finance/ar_aging.csv`, `finance/invoices.csv`, `finance/payments.csv`
- `customers/customers.csv`, `customers/contacts.csv`, `customers/contracts.csv`
- `support/tickets.csv`
- `docs/collections_policy.md`, `docs/templates/collections.md`

The bank feed without engineering: the staff accountant already downloads bank and Stripe activity every morning for cash application. The tool takes that same file by upload. `finance/payments.csv` stands in for it here. A direct bank connection is a later option, not a requirement.

Not in the data room, to be created and labelled as invented: customer replies to reminders (stretch item), an outbox standing in for real email sending.

## 7. Checks the first run must reproduce

`npx tsx scripts/check.ts` prints these from the exports; the live run must show the same.

- 117 open invoices totalling $1,430,632; 54 overdue totalling $633,245 across 51 customers.
- Overdue by group: disputed 13 ($305,124), cash to apply 6 ($83,448), clear to chase 17 ($180,662), needs a person 1 ($43,680), failed card 15 ($13,191), on hold 2 ($7,140).
- 7 unapplied receipts totalling $87,335: six matched outright, one (Kingsway Engineering Group, $5,100) fits two invoices and goes to Priya.
- Jessop & Orwell ($62,688, a top-50 account) shows as cash to apply, not as a chase.
- INV-25433 (Northgate Creative, $799) is one day from automatic write-off.
- Every non-card invoice more than 21 days overdue is disputed, on hold or already paid. Nothing older than three weeks is actually waiting on a reminder.

## 8. Stack

- Next.js app deployed on Vercel, every push to `main` going live at `ledgerline-project.vercel.app`.
- Supabase Postgres for the loaded exports, classifications, drafts, decisions and the log.
- Claude API, server side only, for ticket reading and drafting.

## 9. Build sequence

No time boxes. A working version on the live link first, then rounds of use and improvement.

Core demo:

1. Schema and data load from the CSVs. Done.
2. Rule-based sorting and payment matching, checked against section 7. Done.
3. Queue and status page showing real results. Done.
4. AI ticket reading for disputes, holds and complaints.
5. Reminder drafting with the code checks and an approve step.
6. One dispute brief, end to end, on a real disputed invoice.

If time allows, in this order:

7. Hold briefs and decision recording with the three-day clock.
8. Failed-card sequence and write-off warnings.
9. Reply handling on invented sample replies.
10. Clickable flow diagram and editable settings on the status page. The status page already lists the rules in order with live counts; making it clickable and editable does not change any result, so it comes last.

Kept for the end: demo video and one-page description.

## 10. Out of scope today, and what comes next

- Writing back to QuickBooks and Stripe (the tool prepares; Priya executes).
- Real email sending.
- Reading and answering real customer replies. Round 9 covers this on invented samples if the day allows; otherwise it is the first item for more time.
- Fixing the cause upstream: renewal invoices raised with wrong seats, discounts and tax (FIN-6).

## 11. Assumptions made instead of asking

| Point | Assumption | Basis |
|---|---|---|
| Reading ticket text with AI | Allowed for the challenge. Live use needs a data processing agreement with the AI vendor first; stated in the one-pager | Support policy; the brief says any AI tools may be used |
| Sending without review | Off to start. Every reminder is approved for two weeks; courtesy and 7-day to accounts outside the top 50 can then be switched on. A setting | Paidly was switched off after one bad send; trust has to be earned with a measured edit rate first |
| Who owns a dispute | The account manager decides, Dana approves credits above the limit, Priya executes | Maya's description of what happens in practice; policy says the account manager decides when chasing resumes |
| Credit approval limit | $1,000, as a setting | Maya's recollection; Dana would confirm |

## 12. Why Paidly failed, and what this tool does differently

From Maya: Paidly chased a long-standing customer for an invoice already paid by wire. Cash application lags three to five days and Paidly only saw what QuickBooks showed as open. Dana switched it off. Separately, the CEO stopped an aggressive reminder sequence after a customer complained to him.

Her conditions for trusting reminders again, and where each is met:

| Condition | Where it is met |
|---|---|
| Nothing goes to anyone who has paid | Guardrails 2 and 9 |
| Nothing goes to anyone with a live dispute or open complaint | Guardrail 1 |
| Priya can see why each reminder went out and stop or correct it | Guardrail 8 |
| A person reads anything to a top-50 account or anything that reads like a threat | Guardrails 3 and 4 |

How big the hole is, from the ledger:

- Non-card payments take a median of 3 days to be applied after the money arrives.
- In the last 12 months, a tool working only from QuickBooks status on the policy schedule would have sent 120 reminders for invoices already paid, to 96 customers. Customers tend to pay about a week late, which is when the 7-day reminder fires.

Backtest of the payment check on every wire, ACH and cheque receipt since 2022 (2,559), using only what the bank line shows on the day it arrives:

- 97.4% identified the correct invoice outright (73% from an invoice number in the memo, the rest from payer name plus amount).
- 2.6% (67) had more than one candidate invoice, with the right one always among them. These hold all candidates and go to Priya.
- None matched the wrong invoice. None were missed.

That result is too clean to be the whole story, because the data room's bank lines are tidy. So the same test was run again with every bank line deliberately degraded the way real feeds degrade them: names cut to 14 characters, abbreviated, mistyped, prefixed with bank text or replaced by a third-party payer; 40% of memos blanked and 10% of invoice numbers mistyped; 8% short-paid by a bank fee and 3% half-paid. `npx tsx scripts/backtest.ts` reproduces it.

| Result on degraded bank lines | Share |
|---|---|
| Right invoice identified outright | 77.0% |
| Right invoice held among several, sent to a person | 22.7% |
| Wrong invoice proposed | 0 |
| Missed: the paid invoice was not held | 0.3% (7 of 2,559) |

What this shows: messy bank lines move work to Priya (about one receipt in four instead of one in forty) but rarely let a paid invoice through. All 7 misses are half-payments from a payer the tool could not recognise, with no usable memo. Those receipts are not lost: each lands in the queue as a receipt nobody can place.

On the same-amount rule: holding any open invoice for the same amount, when the payer is not recognised, held 0.17 extra invoices per receipt in the degraded test and never more than 5 on one receipt. A tight date window (45 days after due) cut that by about 20 invoices over five years but caused 18 extra misses, so the window is set wide (150 days) and the count of invoices held per receipt is tracked.

Limits: the degradation is invented, not observed from Ledgerline's bank, and no test can cover payments that had not yet reached the bank.

## 13. Hours and running cost (estimates until measured)

Reminder volume once paid invoices are screened out: about 19 a week, of which about 3 need a person (top-50 accounts and every 45-day notice).

| Priya's time | Today | With tool |
|---|---|---|
| Working out who to chase | 5 | 0.5 |
| Writing reminders | 4 | 0.5 |
| Replies, disputes, calls, notes | 6 to 7 | 3 |
| Total | 15 to 16 | about 4 |

The tool logs every item Priya touches, so the real figure is measurable in the first week of use.

For the first two weeks, with nothing sending unreviewed, Priya approves all of the roughly 19 reminders a week. At a minute or two each that adds about half an hour, so about 4.5 hours a week to start, still under the target of 5.

Running cost per month at list prices: AI usage under $5 (about 0.6M input and 0.1M output tokens on Claude Sonnet 5.5), plus $45 hosting (Vercel Pro $20, Supabase Pro $25). About $50 in total. Paidly was billed $2,736 for its six weeks.

## 14. What it does to the overdue balance (estimates)

Target: $633,245 down a third, to about $422,000.

| Piece | Today | Effect | Confidence |
|---|---|---|---|
| Already paid, unmatched | $78,348 | Clears as soon as the cash is applied. Same-day matching keeps it near zero; it averaged about $82,000 at month-ends over the last 12 months | High |
| Disputed | $309,000 (14 invoices, one of them shown under On hold) | Leaves overdue as each is corrected and reissued. New disputes keep arriving (about $116,000 raised in September, $191,000 in October). At a one-week turnaround the standing balance is about $110,000; at three weeks about $185,000 | Depends on account managers deciding inside the clock |
| Failed cards | $16,455 | Up to all of it; assume half | Low on the balance. Matters more for bad debt: card write-offs on 2025 invoices were $71,300 |
| Clear to chase | $229,442 | No reduction assumed | Not claimed |

Result: about $350,000 if disputes turn in a week (45% down), about $430,000 if they take three weeks and no cards recover (32% down). Without dispute decisions the tool alone delivers about 12%.

A fair test needs the right baseline. Overdue peaks every autumn and falls on its own: $597,000 at October 2025 fell to $316,000 by April 2026, and $434,000 at October 2024 fell to $225,000 by April 2025, both without any tool. Judged against today's $633,245, April would look like a win regardless. The honest comparison is the same month a year earlier: April 2027 against April 2026's $316,000, where a third down means about $211,000.

Also on the status page as a permanent counter: reminders sent to a top-50 account without a person reading them. It should always read zero. The roughly three reminders a week that need a person are every reminder to a top-50 account at any stage (about 7 a month) plus every 45-day notice (about 7 a month).
