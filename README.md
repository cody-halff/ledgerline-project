<img src="public/logo.svg" alt="Collections Desk" height="44">

# Collections Desk, for Ledgerline

Built for the Scaleworks AI Operator Challenge. Process: FIN-1, collections and payment reminders,
with cash application and dispute handling.

Live: https://ledgerline-project.vercel.app (the app's own Help page explains every screen)

## What it does

Once a day, and whenever someone presses Refresh, it reads the invoice ledger, the bank and Stripe
receipts and the support tickets, and puts every open invoice in exactly one group with a written
reason, an owner and a next step.

| Order | Question | Group | What happens |
|---|---|---|---|
| 1 | Has money that could be for this invoice already arrived? | Cash to apply | Held. A person applies the receipt. |
| 2 | Legal, regulator, chargeback or cancellation ticket, or an open complaint? | On hold | Held. Head of Support. |
| 3 | Is the customer disputing this invoice, or the same recurring charge? | Disputed | Held. Brief to the account manager, three-day clock. |
| 4 | Did the card payment fail? | Failed card | Card notice, sent by a person once the wording is approved. |
| 5 | More than 5 days before the due date? | Not due yet | Nothing. |
| 6 | Top-50 account, final notice, or over 90 days? | Needs a person | Draft only. A person sends. |
| 7 | Otherwise | Clear to chase | Reminder drafted from Ledgerline's own template. |

## What is AI, what is code, what is a person

| Job | Done by | Why |
|---|---|---|
| Reading support tickets for disputes and escalations | AI (read twice; two different answers go to a person) | Tickets are free text. Keywords miss 7 holds and wrongly flag an "attorney" on staff. |
| Summarising a dispute for the account manager | AI | Same. |
| Checking a person's edit to a reminder for threats or wrong facts | AI | Only on edited wording. |
| Sorting, stages, payment matching, credit arithmetic, who may send what | Code | Must be the same every time and explainable line by line. |
| Reminder wording | Ledgerline's templates, filled by code | No AI-written text reaches a customer. The failed-card notice is the one draft written for the tool; the VP Finance edits and approves it first. |
| Deciding a dispute, approving a credit, applying cash, second and final reminders, anything to a top-50 account | A person | The COO's conditions. |

## Safeguards

- Nothing is sent on its own until a stage has earned it: 30 reviewed sends, 10 working days, 5% or
  fewer edited, no misses. Only the courtesy note and first reminder can ever be automatic.
- Automatic sending also stops if the bank file is stale, reminder history has not been loaded, a
  receipt cannot be placed with any customer, or tickets are waiting to be read.
- No invoice is chased twice inside seven days.
- Email is in test mode: every message goes to one test inbox. Live delivery is refused until a
  verified sender address and a real pay link are set.
- Every action is in the audit trail and can be undone.

## Evidence

- `AUDIT.md`: the app audit, every check, each bug found and fixed.
- `npx tsx scripts/audit.ts`: 131 checks of the rules and arithmetic. Needs no database or key.
- `npx tsx scripts/backtest.ts`: 2,559 past receipts replayed through the payment check, as they are
  and deliberately damaged. No wrong invoice proposed in either.
- The app's "What it gets wrong" page: every error found on the data room records and what was done.
- The app's "Against the targets" page: each of the COO's targets with where it stands, the hours
  model and what moves the overdue balance. A note with the same figures goes to the COO on Mondays.

## Run it

1. `npm install`
2. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
3. Set the environment variables below.
4. `npm run dev`, open the page and choose "Reload data room".

To rehearse a demonstration, "Start over" (top right) puts the app back to a clean start in a few
seconds. It clears every decision, send and setting and keeps what the AI has already read, so the
figures do not shift. "Reload data room" reads every ticket again and takes about four minutes.

| Variable | Needed | For |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Yes | The database |
| `ANTHROPIC_API_KEY` | Yes | The AI Reader, briefs and edit check |
| `RESEND_API_KEY`, `TEST_INBOX` | To send | Email, redirected to the test inbox |
| `CRON_SECRET` | Recommended | Only the hosting timer can start the daily run |
| `EMAIL_FROM` | To go live | Sender address on a verified domain |

## Where things are

| Path | What |
|---|---|
| `lib/engine/` | The sort, payment matching and keyword rules. Pure functions. |
| `lib/ai/` | The three AI calls: read tickets, write a brief, check an edit. |
| `lib/run.ts` | One run, from database to results. |
| `lib/reader.ts` | Which tickets are read, the second read, corrections shown to the reader. |
| `lib/reminders.ts`, `lib/batch.ts`, `lib/templates.ts` | Drafts, the gap rule, readiness, the automatic batch. |
| `lib/disputes.ts` | Contract arithmetic, credits, repeating credits, the decision clock. |
| `lib/upload.ts` | Recognising and loading files. |
| `app/api/` | One route per kind of action. `app/api/cron` is the daily run. |
| `data/` | The data room exports. All of it is fictional. |
| `BUILD_SPEC.md` | The original design and the as-built notes. |

## Not built

Logins; connections to QuickBooks and the ar@ mailbox; reading customer replies; attaching the
invoice PDF. Each is on the Help page with what it needs.
