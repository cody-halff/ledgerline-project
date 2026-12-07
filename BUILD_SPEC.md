# Ledgerline collections desk: build spec

Scaleworks AI Operator Challenge. Process chosen: FIN-1 (collections and payment reminders), with the parts of FIN-2 (cash application) and dispute handling that decide who should be chased at all.

Status: draft 2, revised after Cody's review. Stack confirmed from the repository: Next.js 16, React 19, Tailwind 4, TypeScript, deployed from `main`.

## 1. Why this process

Headline for the demo and the status page: a tool working from QuickBooks status alone would have sent 120 reminders for already-paid invoices in the last 12 months. The payment check here, backtested on 2,559 receipts, sent none.

- The board calls cash collection the main risk; the company runs at break-even with $2.99M cash.
- Overdue receivables at 31 Oct 2026: $633,245 across 54 invoices and 51 customers.
- Most of that is not a chasing problem:

| Group | Invoices | Amount | Share | What it needs |
|---|---|---|---|---|
| Disputed in a support ticket, customer withholding | 14 | $309,000 | 49% | A decision and a corrected invoice |
| Already paid, cash unmatched | 5 | $78,348 | 12% | Applying the payment |
| Failed card | 16 | $16,455 | 3% | A card-update sequence |
| Clear to chase | 19 | about $229,000 | 36% | A reminder |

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
2. No reminder for an invoice with a possible matching payment in the bank or Stripe feed, applied or not. The bar to hold is low (same customer, or same amount); the bar to apply cash is high (one unambiguous invoice). The check runs again at the moment of sending, not only when the draft is made.
3. Nothing sends to a top-50 account without a person's approval.
4. No threat of suspension, collections agency or legal action unless Dana has approved that message. The current 45-day template breaks this rule and is replaced. A second AI read flags any draft that reads like a threat, whatever words it uses, and routes it to a person.
5. Recipient must be an active billing contact. Contacts marked as having left the firm are never used.
6. The account manager is notified before finance contacts one of their accounts.
7. Every send, hold and decision is logged with its reason.
8. Every reminder shows why it is going out (stage, checks passed, what was looked at), and Priya can stop or edit it herself before it sends.
9. Every reminder tells the customer to reply if they have already paid, and such a reply puts the invoice on hold automatically. This covers payments still in transit that no feed can see.
10. An "I've paid" hold expires. Defaults, both settings: 5 working days for wire and ACH, 10 for cheque. The automatic reply asks for the payment date, amount and reference. If no matching receipt has arrived by expiry, the invoice returns to Priya with the customer's reply attached. Each invoice gets one such hold; a second claim goes straight to Priya.
11. No fresh bank file, no reminders to wire, ACH or cheque payers. The tool never sends on yesterday's receipts. If the day's file has not been uploaded by a set hour, it holds those sends, tells Priya and Dana, and releases them after re-checking once anyone in finance uploads the file. Sorting, briefs, dispute routing and drafting carry on.

## 6. Data

Loaded from the data room exports as of 31 Oct 2026:

- `finance/ar_aging.csv`, `finance/invoices.csv`, `finance/payments.csv`
- `customers/customers.csv`, `customers/contacts.csv`, `customers/contracts.csv`
- `support/tickets.csv`
- `docs/collections_policy.md`, `docs/templates/collections.md`

The bank feed without engineering: the staff accountant already downloads bank and Stripe activity every morning for cash application. The tool takes that same file by upload. `finance/payments.csv` stands in for it here. A direct bank connection is a later option, not a requirement.

Not in the data room, to be created and labelled as invented: customer replies to reminders (stretch item), an outbox standing in for real email sending.

## 7. Checks the first run must reproduce

- 117 open invoices totalling $1,430,632; 54 overdue totalling $633,245 across 51 customers.
- 7 unapplied payments totalling $87,335. Five match overdue invoices ($78,348), two match invoices not yet due.
- Kingsway Engineering Group's $5,100 payment has two candidate invoices and must go to Priya, not auto-match.
- At least 14 disputed invoices totalling $309,000, including INV-25787 (Riverside Partners, $60,576) and INV-25730 (Westbrook Engineering Group, $47,904).
- 16 failed-card invoices totalling $16,455. INV-25433 (Northgate Creative, $799) is at 149 days, one day from automatic write-off.
- 6 overdue invoices belong to top-50 accounts ($305,760). Jessop & Orwell ($62,688) must show as already paid, not as a chase.

## 8. Stack

- Next.js app deployed on Vercel, every push to `main` going live at `ledgerline-project.vercel.app`.
- Supabase Postgres for the loaded exports, classifications, drafts, decisions and the log.
- Claude API, server side only, for ticket reading and drafting.

## 9. Build sequence

No time boxes. The aim is a working version on the live link as early as possible, then as many rounds of use and improvement as the day allows.

First working version, in this order:

1. Schema and data load from the CSVs.
2. Rule-based sorting and payment matching, checked against section 7.
3. AI ticket reading for disputes and holds.
4. Queue and status page showing real results.

Then, each as its own round on the live link:

5. Reminder drafting with the code checks.
6. Account briefs for disputes and holds, with decision recording.
7. Process diagram and editable settings on the status page.
8. Failed-card sequence and write-off warnings.
9. Reply handling on invented sample replies.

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
| Sending without review | Courtesy and 7-day reminders to accounts outside the top 50 send on their own. Later stages need approval. Both are settings | Collections policy requires a person only for top-50 accounts and for threats; Maya wants most of the job automated |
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

Limits: the backtest uses the data room's payer names, which are cleaner than a real bank feed, and it cannot test payments that had not yet reached the bank.

## 13. Hours and running cost (estimates until measured)

Reminder volume once paid invoices are screened out: about 19 a week, of which about 3 need a person (top-50 accounts and every 45-day notice).

| Priya's time | Today | With tool |
|---|---|---|
| Working out who to chase | 5 | 0.5 |
| Writing reminders | 4 | 0.5 |
| Replies, disputes, calls, notes | 6 to 7 | 3 |
| Total | 15 to 16 | about 4 |

The tool logs every item Priya touches, so the real figure is measurable in the first week of use.

Running cost per month at list prices: AI usage under $5 (about 0.6M input and 0.1M output tokens on Claude Sonnet 5.5), plus $45 hosting (Vercel Pro $20, Supabase Pro $25). About $50 in total. Paidly was billed $2,736 for its six weeks.

## 14. What it does to the overdue balance (estimates)

Target: $633,245 down a third, to about $422,000.

| Piece | Today | Effect | Confidence |
|---|---|---|---|
| Already paid, unmatched | $78,348 | Clears as soon as the cash is applied. Same-day matching keeps it near zero; it averaged about $82,000 at month-ends over the last 12 months | High |
| Disputed | $309,000 | Leaves overdue as each is corrected and reissued. New disputes keep arriving (about $116,000 raised in September, $191,000 in October). At a one-week turnaround the standing balance is about $110,000; at three weeks about $185,000 | Depends on account managers deciding inside the clock |
| Failed cards | $16,455 | Up to all of it; assume half | Low on the balance. Matters more for bad debt: card write-offs on 2025 invoices were $71,300 |
| Clear to chase | $229,442 | No reduction assumed | Not claimed |

Result: about $350,000 if disputes turn in a week (45% down), about $430,000 if they take three weeks and no cards recover (32% down). Without dispute decisions the tool alone delivers about 12%.

A fair test needs the right baseline. Overdue peaks every autumn and falls on its own: $597,000 at October 2025 fell to $316,000 by April 2026, and $434,000 at October 2024 fell to $225,000 by April 2025, both without any tool. Judged against today's $633,245, April would look like a win regardless. The honest comparison is the same month a year earlier: April 2027 against April 2026's $316,000, where a third down means about $211,000.

Also on the status page as a permanent counter: reminders sent to a top-50 account without a person reading them. It should always read zero. The roughly three reminders a week that need a person are every reminder to a top-50 account at any stage (about 7 a month) plus every 45-day notice (about 7 a month).
