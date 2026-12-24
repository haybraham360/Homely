# Launch, step by step

What to do to put Homely in people's hands, in order. docs/12 has the full checklist, and only the owner ticks it. **Real money must not move until every line there is ticked.**

Never paste a key or password into a chat, a ticket or this repository, which is public.

## Costs to expect

Prices change, so check each one before you decide.

| What                                             | Needed for                                                   |
| ------------------------------------------------ | ------------------------------------------------------------ |
| Apple Developer account (paid, yearly)           | iPhone app, Apple sign-in, iPhone notifications              |
| Google Play developer account (paid once)        | Android app                                                  |
| Supabase plan with daily backups (paid, monthly) | docs/12 asks for backups before real money                   |
| A web domain (paid, yearly)                      | Terms and privacy pages, booking emails                      |
| Lawyer and accountant                            | The law and money lines in docs/12                           |
| Claude API with a spending limit (optional)      | Better search. Without it the simple search runs, at no cost |

Free to start: Paystack test account, Expo account, Firebase project (Android notifications), Resend, Supabase's free plan for testing.

## 1. Start now: slow, and only you can do them

- [ ] Register the business, and apply to Paystack for live payments
- [ ] Give a lawyer [the terms](terms.md), [the privacy policy](privacy-policy.md) and [the host agreement](host-agreement.md). All three are drafts with gaps in [square brackets]
- [ ] Ask the lawyer whether we may collect guests' money and pay hosts later, about data protection, and about each state's rules (docs/12, "Rules to look into")
- [ ] Ask an accountant about VAT on our fee and state taxes on stays
- [ ] Check that the name "Homely" is free to use, and get the domain
- [ ] Choose a WhatsApp number for support, and who answers it during check-in hours
- [ ] Order an app icon. Today's is Expo's placeholder

## 2. Test with pretend money

- [ ] Put a Paystack **test** key in `supabase/functions/.env`, then pay and cancel on a phone
- [ ] Go through the phone checks in PROGRESS.md

## 3. Create the production project

Claude Code can do most of this with you, but only when you ask for each step.

- [ ] Create a Supabase project used for nothing else, on a plan with backups
- [ ] Deploy the server functions **first**, then apply the database migrations. Keep that order for every later update too
- [ ] Set the functions' secrets. `.env.example` lists them. `ALLOW_LIVE_PAYMENTS` stays unset until step 5
- [ ] Put `jobs_url` and `jobs_secret` in Supabase Vault. Without them no refund is sent
- [ ] Follow "hosted project" in PROGRESS.md: email code time, email sender, exposed schemas, the address header for search limits
- [ ] `npm run setup:project -- --project <name>` loads places, tags and holidays
- [ ] Give yourself the operator role (docs/runbook.md), sign in on a phone and turn on notifications
- [ ] Run `select clean_up();` once in the SQL editor. It should answer with counts and no warning about the sign-in log
- [ ] Try restoring a backup, into a different project
- [ ] Turn bookings off and on again (docs/runbook.md), and check that the app says so
- [ ] Load test the search

## 4. Stays

- [ ] One city, 20 to 30 good stays, each visited or checked by video
- [ ] A signed agreement from every host
- [ ] Load them, look at each on a phone, publish (docs/runbook.md)
- [ ] `npm run check:launch -- --project <name>` shows no "NOT YET"

## 5. First real money

- [ ] Every other line in docs/12 is ticked
- [ ] Put in the live Paystack key, set `ALLOW_LIVE_PAYMENTS`, and add our webhook address in Paystack
- [ ] Book one stay yourself. Pay, cancel, and match both to the bank statement

## 6. Release

- [ ] Fill in `EXPO_PUBLIC_SUPPORT_WHATSAPP`, `EXPO_PUBLIC_TERMS_URL` and `EXPO_PUBLIC_PRIVACY_URL`. The app hides each until it is set
- [ ] `npm run check` and `npm run check:release`, then the security review
- [ ] Our team, then 20 to 50 invited guests, then Android over several days, then iPhone
- [ ] [The store listing](store-listing.md) has the words and the privacy answers
- [ ] Open the store reviewer's account and make its booking just before sending the app in. After the review, cancel the booking, then close the account ("For the reviewer" there)

## Every day after that

One named person, with one more who can take over:

1. Run `select warn_operator();` in the SQL editor, even when no alert came. **If our server itself is down, no alert can be sent.**
2. Pay the hosts who are due (docs/runbook.md, "Pay hosts").
3. Answer reports of stays and chats within 24 hours.

If something goes wrong with money: turn bookings off, tell the guests affected, then look for the cause.
