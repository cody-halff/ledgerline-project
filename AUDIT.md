# App audit, 7 December 2026

First full test of everything built so far. Each check was run against the live app
(https://ledgerline-project.vercel.app) or the code, and anything changed was put back afterwards.
The data was then reloaded from the data room, so the app is at a clean baseline.

## Result

| | Checks | Passed | Bugs found | Fixed | Left open |
|---|---|---|---|---|---|
| Rules and calculations (`npx tsx scripts/audit.ts`) | 87 | 87 | 2 | 2 | 0 |
| Live data adds up (database queries) | 18 | 18 | 0 | 0 | 0 |
| Actions refuse bad input | 28 | 28 | 0 | 0 | 0 |
| Actions do what they say, and undo | 31 | 30 | 2 | 2 | 0 |
| Pages load | 26 | 26 | 0 | 0 | 0 |
| Reload from the data room | 1 | 0, then 1 | 2 | 2 | 0 |
| Not tested | 4 | | | | 4 |

## Bugs found and fixed

1. **Reload data room failed and left the app empty.** A default setting was null and the settings table
   refuses nulls, so the reload stopped after wiping the data. Fixed; the audit script now checks no default is null.
2. **Loading a partial file blanked fields.** The AR aging export has no invoice type or billing period.
   Loading it as the invoice ledger would have set those to empty on 117 invoices. Now only the columns a
   file carries are updated. Confirmed live on one invoice.
3. **The AI Reader tied an old complaint to a newer invoice.** On the fresh reload it named INV-25769
   (issued 24 August) as the subject of a 2 July ticket, and the invoice moved from Failed card to Disputed.
   The sort now accepts a named invoice only if the customer wrote its number or the invoice already existed.
4. **A hold a person added was queued for a person to review.** It now shows as "Hold added by a person".
5. **The Sent tile counted loaded history as "not sent".** Corrected.
6. **The test inbox address was shown in full on the public audit page.** Shortened.
7. **The target label on the overview chart sat behind the bars and could not be read.** Now boxed and
   drawn above them.

After the last fix was deployed the sort was run again on the live data: INV-25769 is back in Failed card,
and the groups match the baseline (Disputed 16, Failed card 15, 117 open invoices).

## What was tested

### Rules and calculations (87 checks, in `scripts/audit.ts`)
- The sort: every open invoice in exactly one group, amounts add to $1,430,632, overdue is 54 invoices and
  $633,245, precedence between groups, no top account in Clear to chase, stage boundaries.
- Payment matching: payer and amount, memo, cut-off names, unknown payers, ambiguous and unmatched receipts.
- Dispute arithmetic: contract term in force, annual and quarterly invoices, credits for seat counts,
  seats removed, percentage discounts, void requests, and refusing numbers the customer did not write.
- The three-day decision clock across weekends.
- Reminder drafts: all four templates fill completely, name the invoice and amount, never go to a contact
  who has left.
- The gap rule: same stage, other stage, hand-sent mail with no stage, other invoices, skipped reminders.
- Readiness for automatic sending: 13 cases covering each condition that must hold.
- File recognition: all six file types, and refusing contracts, unknown files and the raw bank layout.
- The email safety switch: live needs both the setting and a sender address.

### Live data (18 queries)
Invoice states against the ledger, group counts and amounts against the overview, receipts against holds,
AI reads against tickets, dispute briefs against disputed invoices, thirteen months of history.

### Actions refuse bad input (28 calls)
Overruling without a reason, switching a stage to automatic before it is ready, switching the final notice
to automatic, going live with no sender address, applying a receipt to an invoice of a different amount,
approving a credit that is not waiting, a credit larger than the invoice, unknown invoices, receipts and
actions, empty and unrecognised files, bad time entries, the timer address without its key.

### Actions do what they say, and undo (31 steps)
- AI Reader checks: confirm, overrule with a reason (invoice released), undo both.
- Spot check: agree, "reader missed it" (invoice moved to On hold), undo both.
- Disputes: credit under the limit (straight to reissue), credit over the limit (to VP Finance), approve,
  send back, corrected invoice issued (overdue fell by $60,576, open AR by the $8,448 credit), invoice
  stands (hold released), reopen from every state, send the brief (one email to the test inbox).
- Cash: apply, pick between two invoices (the other released), rule out, undo each.
- Reminders: mark sent with edited wording (recorded as edited), not sent with a reason, undo each, the edit
  check flags a threat and passes a harmless edit, send from the tool (one email to the test inbox).
- Settings: change two values, see the review queue change, change them back.
- Time log: enter and clear a day.
- Files: reload two receipts, a partial ledger row, a partial ticket row, and a reminder-history file with
  one row matched by invoice, one by recipient, one unmatched. Gap rule and counts changed as expected.
  Loaded history removed again.
- Daily run started by hand: read, sorted, wrote briefs, sent nothing (no stage is automatic).
- Every step appears in the audit trail with who and when.

### Pages (26 addresses)
All load. An unknown group gives "not found". No browser console errors on the reminders page.

## Not tested

1. **The automatic batch actually sending.** Testing it means lowering the readiness rules and switching a
   stage to automatic, which is the control the COO asked for. Left for the owner to do deliberately.
   It would put about 15 emails in the test inbox.
2. **The timer firing on its own.** First run is 5am Central the day after hand-in. The same run started by
   hand works.
3. **Live email delivery.** Needs a verified sender domain. The switch refuses without one.
4. **Phones and small screens, and screen readers.** Not checked.

## Things to know that are not bugs

- **The AI Reader is not perfectly repeatable.** Three full reads of the same 291 tickets differed on two
  or three tickets each time. See the "What it gets wrong" page.
- **Anyone with the link can use every button.** There are no logins.
- **The timer address should be given a key.** Add `CRON_SECRET` in the hosting settings; until then it
  relies on a header that can be imitated.
- **Clicks made by the browser automation in the first second after a page loads sometimes did not
  register.** Direct clicks worked every time and the console shows no errors, so this looks like the
  automation, not the app. Worth a human check.

## Cost of the audit

One full reload: 291 tickets read and 17 briefs written, about 129,000 tokens in and 60,000 out, roughly
$0.86. Two test emails to the test inbox.

## Follow-up the same day

### Automatic batch, tested with the owner's go-ahead

| Check | Result |
|---|---|
| Switching a stage on before it is ready | Refused three times, each time naming what was missing |
| Daily run with the one-day wait | 0 sent, 14 waiting |
| The batch button | 14 sent, all redirected to the test inbox, none to a customer, none edited, no unfilled fields |
| A reminder marked "don't send" beforehand | Left out |
| The button pressed again | 0 sent |
| Daily run once the wait had passed | Sent exactly the 1 that was due |
| Top accounts, second and final reminders | None sent |

All 15 were undone and every setting put back. The lock refuses again.

### Found while closing the "What it gets wrong" page

8. **The tool would have chased the next invoice of a charge the customer is disputing.** Two customers
   (Wexler Media, Banerjee Petrov Engineers) dispute one invoice and have a later one for exactly the
   same amount, queued for a courtesy note. A later invoice for the same amount is now held with the
   disputed one. Disputed went from 16 to 18 invoices, Clear to chase from 29 to 27.
9. **A credit on a monthly invoice was shown for one month only.** The brief now says it repeats and
   gives the total across the contract term.
10. **A receipt the tool could match to no customer did nothing.** It now stops automatic sending and
    warns on the Reminders page until a person says who paid or rules it out. In the replay of 2,559
    damaged receipts, all 7 missed part-payments were of this kind.
11. **Live delivery would have sent a placeholder pay link.** Live is now refused until a real pay link
    is set, and a message with a placeholder link or a made-up address cannot be sent to a customer.
12. **"1 days late".** Fixed.

### Measured

| Question | Answer |
|---|---|
| Does the reader give the same answer twice? | Read all 297 tickets twice: 2 differed, neither holding an invoice |
| Does it pass tickets it should flag? | 257 passed tickets re-read one by one by a second AI reviewer during the build: 0 should have held an invoice, 3 borderline. Not yet checked by Ledgerline staff. |
| Is it fooled by the tickets that fool keywords? | It now reads all 24 keyword-flagged tickets: agrees on 23, rejects 1 (a staff "supervising attorney"), and adds 7 holds no keyword finds |


## Three additions, built and tested the same day

| Addition | What it is |
|---|---|
| Failed-card notices | A notice from 3 days after a card charge fails and a last one in the two weeks before write-off. Draft wording, approved once by the VP Finance, sent by a person, never automatic. |
| Against the targets | Each of the COO's targets with where it stands, the hours model, what moves the overdue balance, who is holding a dispute. |
| Weekly note | The same figures as a plain-text email to the COO on Mondays, or sent by hand. |

| Check | Result |
|---|---|
| Card notice sent before the wording is approved | Refused |
| Card notice marked as sent before approval | Refused |
| Card notice marked "don't send" before approval, then undone | Allowed, and undone |
| Approving the wording | 15 notices move into the to-send list (28 becomes 43) |
| Sending one card notice | Went to the test inbox, not to the customer; every field filled; no threat in the wording; not marked automatic |
| Automatic batch with card notices waiting | Sent none |
| Withdrawing approval | Notices locked again |
| Weekly note sent by hand | Went to the test inbox; recorded in the audit trail |
| Monday daily run straight afterwards | Did not send a second note ("one has already gone this week") |
| Weekly note address that is not an email address | Refused |
| Yearly figures against the data room files | Card write-offs last full year: $71,995 on 47 invoices, matching a separate count |
| Figures on the live app against the same calculation run locally | Identical |

Everything was undone afterwards: no reminder rows, wording unapproved. The weekly-note send stays in the audit trail.

One figure changed as a result. The plan had told the COO that about three reminders a week stay with a
person. Counted from the last 12 months of the ledger it is up to 7.1 a week before holds. It is on the
"What it gets wrong" page.

The rule and calculation script now has 131 checks, all passing.

## Ready for the demo recording

Three things were added so the demo can be recorded from a clean start and can show the hours saved.

| Added | What it does |
|---|---|
| Start over (top right) | Clears every reminder, check, decision, applied receipt, setting and time entry. Keeps the AI reads and the dispute briefs, so it takes seconds and the figures cannot shift. |
| Hours chart on "Against the targets" | Three bars: today, the first two weeks, after that. Headline: 12.7 hours a week back, about 660 hours a year. |
| Wording fix | The hours table said "1 disputes a week". It now reads "1 dispute a week". |

| Check | Result |
|---|---|
| Full "Reload data room" on the live app | 3.5 minutes. 297 tickets read twice, 18 briefs written. Every group count and amount the same as before the reload. |
| Tickets where the two AI reads disagreed on that reload | 4 (T880019, T880617, T880808, T880964). None holds an invoice. |
| Demo steps run in order: apply a $62,688 receipt, confirm one AI Reader check, correct a $60,576 disputed invoice with an $8,448 credit, send one reminder, log 25 minutes of reply time | Overdue $633,245 to $509,981. Reminders 28 to 27. AI Reader checks 14 to 13. Receipts 7 to 6. Hours row turns from "Estimate" to "On track". |
| Start over afterwards | 6 seconds. 297 reads and 18 briefs kept, 0 tickets re-read. Every figure back to the start. No reminders, checks, decisions or time entries left. Failed-card wording unapproved, email in test mode. |

The app was left at that clean start.

## Morning of hand-in, 8 December 2026

| Item | Result |
|---|---|
| The daily timer firing on its own (item 2 under "Not tested") | Fired at 5:00am Central. Run completed, nothing sent, recorded in the audit trail as "timer". |
| Demo recorded on the live app, 6:24 to 6:42am | Receipt applied, AI hold confirmed, dispute sent, decided, approved and reissued, time logged, reminder sent. Every step went through and is in the audit trail. |
| App reachable with no login | Checked from outside the owner's account. |

Changes after the audit above, all wording or layout:

| Change | Why |
|---|---|
| Sidebar: "Invoices by group" is folded until clicked | It repeated most of the To do list below it. |
| Disputes: after an action the list follows the dispute to its next tab and says what the next step is | A decided dispute looked as if it had vanished. |
| Send buttons read "Send email" | Plainer. Delivery is unchanged: email stays in test mode, as Settings and Help say. |
