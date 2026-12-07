# Ledgerline collections desk

Built for the Scaleworks AI Operator Challenge. Process: FIN-1, collections and payment reminders.

Live: https://ledgerline-project.vercel.app

It reads the receivables ledger, the bank and Stripe receipts and the support tickets, sorts every open
invoice into one group with a plain-language reason, and holds anything that should not be chased:
invoices already paid, disputed, or on an account with an escalation. `BUILD_SPEC.md` has the full
design, the guardrails, the checks and the assumptions.

## Run it

1. `npm install`
2. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
3. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `ANTHROPIC_API_KEY`.
4. `npm run dev`, open the page and choose "Load the data room".

## Check the numbers without a database

- `npx tsx scripts/check.ts` runs the sorting engine straight off `data/*.csv` and prints the totals.
- `npx tsx scripts/backtest.ts` replays every historical wire, ACH and cheque receipt through the
  payment check, first as the bank lines are, then deliberately degraded.

## Where things are

- `lib/engine/rules.ts`: the sorting rules, in order. The status page is drawn from this list.
- `lib/engine/match.ts`: matching a bank line to an invoice.
- `lib/engine/sort.ts`: one group and one reason per invoice.
- `lib/run.ts`: one run, from database to results.
- `data/`: the data room exports the tool reads. All of it is fictional.

Nothing is sent to customers from this build.
