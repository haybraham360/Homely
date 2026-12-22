# Build plan

Thirteen phases, 0 to 12, in order. A phase is done only when every item under "Done when" has been checked by running it, not by reading the code.

For each phase: read the listed docs, write a short task list, build test-first, run `npm run check`, run the named reviewers, update `PROGRESS.md`, and tell the owner in plain language what to try on their phone.

## Phase 0: Foundation
**Read:** docs/02, docs/11
**Build:** Expo SDK 58 app with TypeScript strict and Expo Router. ESLint, Prettier, unit tests. Supabase CLI set up for local use. All commands listed in `CLAUDE.md`. Environment check that fails with a clear message when a value is missing. A GitHub Actions file that runs `npm run check`.
**Take care:** scaffold in a temporary folder and move the files in, so these docs are not overwritten.
**Done when:**
- The app opens in Expo Go on a real phone and shows the name.
- `npm run check` passes from a fresh clone.
- `git status` shows no secrets, and `.env` files are ignored.

## Phase 1: Database and sample data
**Read:** docs/04, docs/10. **Reviewer:** db-reviewer
**Build:** first migration from `docs/reference/schema.sql`. Seed script that creates sample hosts and one test guest, then loads `data/`. Turns on `allow_sample_listings` locally only. Generated TypeScript types. Database tests for every item in docs/11, "Database".
**Done when:**
- `npx supabase db reset` followed by `npm run seed` works twice in a row.
- 26 sample stays are searchable locally, and none are when `allow_sample_listings` is false.
- All database tests pass, including the ones proving what guests, hosts and signed-out people can't do.

## Phase 2: Design system and app shell
**Read:** docs/06, docs/07, and look at docs/design/screens.png. **Reviewer:** ui-reviewer
**Build:** tokens, fonts, text styles, and the components listed in docs/06. Five tabs with placeholder screens. A development-only gallery showing every component in every state.
**Done when:**
- ₦ and "Ṣadé, Ọlá, Ẹ̀gbá" display correctly in both fonts on Android and iOS.
- The gallery is usable at the largest system text size and with a screen reader.

## Phase 3: Search brain
**Read:** docs/03, docs/05 (search), and everything in docs/reference. **Reviewer:** search-reviewer
**Build:** the `search` Edge Function: parse, resolve, query, loosen, sentence. Simple fallback parser. Rate limits and daily budget. Search logs. The evals script.
**Owner provides:** a Claude API key with a monthly spending limit.
**Done when:**
- Unit tests cover the resolver, loosening, sentence building and fallback without calling Claude.
- `npm run evals` meets the pass marks in docs/03.
- With the Claude key removed, "2 bedroom Lekki under 150k" still returns sensible results.

## Phase 4: Search screens
**Read:** docs/07 (Explore, Search, Results, Editors), docs/06. **Reviewer:** ui-reviewer
**Build:** Explore with its rows of stays, the search screen, results with swipeable photos, the sentence bar with tappable parts, one editor sheet per part, follow-up box, all empty and error states, paging.
**Done when:**
- The owner can search on their phone, tap a yellow part, change it, and see new results.
- Home rows and tapping a part never call Claude. Prove it with a test.
- Scrolling results and swiping photos stays smooth on a low-cost Android phone.
- Every state listed in docs/07 for these screens can be shown.

## Phase 5: Stay page and map
**Read:** docs/07 (Map, Stay), docs/05 (quote). **Reviewer:** ui-reviewer
**Build:** stay page with photos, facts, "Matches your search", total price and availability calendar. Map view with price pins and the pull-up results sheet, sharing the list's results. First development build through EAS, because later phases need it.
**Owner provides:** Google Maps keys (restricted), Expo account.
**Done when:**
- List and map always show the same stays.
- The price on the stay page equals `quote_booking()` for the same dates.
- The map says the location is approximate, and no API response contains the exact address.

## Phase 6: Accounts and saved stays
**Read:** docs/07 (Sign in, Saved, Account), docs/10. **Reviewer:** security-reviewer
**Build:** email code sign-in, Google, Apple. Profile editing. Saved stays. Account deletion. Return the person to what they were doing after sign-in.
**Owner provides:** Apple Developer and Google Cloud sign-in setup. If these are not ready, ship email sign-in and note the rest in `PROGRESS.md`.
**Done when:**
- Searching works without an account, and saving asks for one, then finishes the save.
- Deleting an account follows docs/10 and is tested.

## Phase 7: Booking and payment
**Read:** docs/08, docs/05, docs/10. **Reviewers:** payments-reviewer, security-reviewer
**Build:** check-and-pay screen, `create-booking`, `paystack-webhook`, `payment-return`, payment status screen.
**Owner provides:** Paystack **test** keys only.
**Done when:**
- A test card payment on a real phone ends with a confirmed booking.
- Every payment case in docs/11 passes, including two people paying for the same dates.
- Closing the app during payment still ends in the right state.

## Phase 8: Trips, cancellations and jobs
**Read:** docs/08, docs/05 (jobs). **Reviewer:** payments-reviewer
**Build:** trips list and details, address reveal after confirmation, cancellation with refund preview, Paystack refunds, scheduled jobs.
**Done when:**
- Cancelling in Paystack test mode creates one refund, even if the button is tapped twice or the job runs twice.
- Expired holds free their dates within two minutes.

## Phase 9: Messages and notifications
**Read:** docs/09, docs/10
**Build:** conversations, live messages, unread counts, report and block, push notifications, booking emails.
**Done when:**
- Two phones can chat live, and a third account can't read it.
- Blocking stops messages both ways.
- Messages typed offline are not lost.

## Phase 10: Hosting and stay import
**Read:** docs/07 (Hosting), docs/12 (Loading real stays). **Reviewer:** db-reviewer
**Build:** hosting view for people with the host role (bookings, messages, blocked dates). Import script for real stays with checks and a dry run. Operator runbook in `docs/runbook.md`.
**Done when:**
- A host sees only their own stays and bookings.
- Importing the same file twice changes nothing the second time.
- The import refuses rows with missing photos, address, host or consent.

## Phase 11: Hardening
**Read:** docs/10, docs/11, docs/12. **Reviewers:** all five
**Build:** end-to-end tests, crash reporting with personal data removed, slow network and offline checks, accessibility pass, performance pass, load test of the search function with Claude mocked.
**Done when:**
- Every reviewer reports nothing serious.
- The targets in docs/01 are measured and met, or the gap is written down.

## Phase 12: Launch
**Read:** docs/12
**Build:** production Supabase project, production keys, store listings, privacy policy and terms pages, a small invited test, then release.
**Done when:** every line in docs/12 is ticked by the owner. Claude Code can't tick the legal and business lines.
