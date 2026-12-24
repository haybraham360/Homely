# Progress

Claude Code updates this at the end of every working session. Keep it short.

**Current phase:** 12, launch: what can be built without the owner's accounts is under way. Phase 11, hardening, is built and all five reviewers report nothing serious; what is left there needs a phone, a budget or the hosted project. Phase 10, hosting and stay import, is built and reviewed, waiting for phone checks. Phase 9, messages and notifications, is built and reviewed (emails are off until there is a domain; push needs a development build). Phase 8, trips, cancellations and jobs, is built and reviewed. Phase 7, booking and payment, is built and reviewed on this computer, waiting for the owner's Paystack test keys and a real-phone test payment. Phase 6 is done except Google and Apple sign-in (waiting on the owner) and the phone checks. Phase 5 is built and reviewed, waiting for phone checks. Phase 4 waits for phone checks. Phase 3 is done except the paid eval run, on hold until the owner has budget (docs/13). Phase 2 still waits for phone checks

| Phase | Status | Date | Notes |
|---|---|---|---|
| 0 Foundation | Done | 22 Dec 2026 | Opens in Expo Go on the owner's phone. `npm run check` passes from a fresh clone in GitHub Actions. Security review: nothing serious, fixes applied |
| 1 Database and sample data | Done | 22 Dec 2026 | 3 migrations, local seed, 263 database tests incl. two real same-moment races. db-reviewer and security-reviewer findings fixed |
| 2 Design system and app shell | Waiting for phone checks | 22 Dec 2026 | Tokens, fonts, 25 components, five tabs, development gallery. 109 unit tests incl. font character check. ui-reviewer and security-reviewer findings fixed. `npm run check:release` keeps the gallery out of release builds |
| 3 Search brain | Done except evals (on hold, no budget) | 23 Dec 2026 | `search` Edge Function: limits, Claude or simple parser, resolver, `search_listings`, loosening, sentence, redacted log. 107 function tests. search-reviewer findings fixed (two rounds). Checked live on the local database with no Claude key: "2 bedroom Lekki under 150k" finds the Lekki Phase 1 stay. `npm run evals` built, not yet run |
| 4 Search screens | Built; waiting for phone checks | 23 Dec 2026 | Explore rows, Search, Results, one editor sheet per part, follow-up box, paging, every state. 163 unit tests, incl. proof that home rows, edits and paging never send text. ui-reviewer and security-reviewer findings fixed. Runs on the simple parser (no Claude key) |
| 5 Stay page and map | Built and reviewed; waiting for phone checks and the first development build | 23 Dec 2026 | Stay page in docs/07 order with the `quote_booking()` total, a dates sheet with taken nights (`unavailable_nights()`), cancellation dates from `refund_rules()`, approximate map. Map view with price pins, grouped pins, the same stays in a pull-up sheet, and Search this area. 227 unit tests, incl. no address or phone ever requested. db-reviewer, ui-reviewer (stay page and map) and security-reviewer findings fixed |
| 6 Accounts and saved stays | Done except Google/Apple sign-in (owner) and phone checks | 23 Dec 2026 | Email-code sign-in sheet that returns you to what you were doing; hearts on results, map, home rows and the stay page, and the Saved tab (saving while signed out asks for sign-in, then finishes the save); Account tab with name editing, sign out and account deletion, checked end to end locally (old sign-in stops working, email unreadable, can sign up again); Trips, Messages and Account invite sign in. `delete-account` function and `delete_account_data()`, safe against a booking or payment at the same moment (two-connection tests). Saving only stays you can see. 327 unit, 336 database, 114 function tests. db-reviewer, payments-reviewer, ui-reviewer (sign-in, saved, account) and security-reviewer findings fixed: a deleted account's old sign-in can no longer write anything back. Google and Apple sign-in wait on the owner |
| 7 Booking and payment | Built; waiting for Paystack test keys and a phone test | 23 Dec 2026 | Check-and-pay screen (phone at first booking, `quote_booking()` breakdown, refund dates, one pay button) and payment status screen. `create-booking`, `paystack-webhook` (older signature, owner's choice), `payment-return` (a redirect: no HTML on Supabase's default domain) and a new `check-payment`, so a payment is confirmed even if the webhook never comes. `start_payment()` records a payment only for a live hold of a live account. Test and live Paystack keys never mix. 389 unit, 355 database, 180 function tests. db-reviewer, payments-reviewer (two rounds), ui-reviewer and security-reviewer findings fixed (saved webhook events keep only listed fields; big bodies are refused while reading). Phase 8 owns two docs/11 cases: webhook never arrives (reconcile job) and a refund event before the charge |
| 8 Trips, cancellations and jobs | Built and reviewed; waiting for Paystack test keys and phone checks | 24 Dec 2026 | Trips list (upcoming, past, cancelled), trip page with address, Maps, call host, price paid and offline copy, and cancelling that shows the exact refund first. `cancel-booking` and `jobs` functions, refunds sent once and read back from Paystack, and the schedule. 445 unit, 481 database, 238 function tests. db-reviewer, payments-reviewer, ui-reviewer and security-reviewer findings fixed |
| 9 Messages and notifications | Built and reviewed; waiting for phone checks | 24 Dec 2026 | Messages list, chat with live updates, unread count, report and block, "Message host" on stay and trip pages, messages kept while offline. Push and booking emails are queued by the database and sent by the `send-notifications` job. Emails stay off until the owner has a domain. `npm run test:live` passes: a third person receives nothing. 488 unit, 570 database, 252 function tests |
| 10 Hosting and stay import | Built and reviewed; waiting for phone checks | 24 Dec 2026 | Hosting screen for hosts only (bookings, calendar, money, messages), blocking and opening nights, real photos on every stay card and page. `npm run import:stays` with a dry run, tried end to end on the local database: bad rows refused, the second run says unchanged. `docs/runbook.md` for operators. db-reviewer, payments-reviewer, ui-reviewer and security-reviewer findings fixed: payouts in two steps, a pin that stays put, old photos removed. 521 unit, 640 database, 252 function tests |
| 11 Hardening | Built and reviewed; waiting for phone checks | 24 Dec 2026 | Crash reports with nothing personal, a screen for when one breaks, a time limit on every request, whole journeys (`npm run test:journeys`), a load test with a stand-in for Claude (`npm run test:load`), and a release check for secrets. Targets in docs/11, with what is still open. All five reviewers' findings fixed, except those listed in docs/13 and below. 538 unit (also in three time zones), 695 database, 257 function tests |
| 12 Launch | Started; most of it waits on the owner | 24 Dec 2026 | Alerts reach operators by push and email, `npm run setup:project`, `npm run check:launch`, support, terms and privacy links (hidden until set). Drafts for the lawyer, the store listing and a step-by-step guide in docs/launch. 578 unit, 729 database, 262 function tests |

## Carry forward

- Account tab parts that come later: photo (needs its own private Storage rules), and help, terms and privacy (waiting on the owner, below).
- Any new write policy also checks `is_live_user()`. When photo uploads arrive, make sure `avatar_path` can only point inside the person's own folder.
- Before release: the Android icons in `assets/images` are still Expo's placeholder art. Homely needs its own, and a white-only one for notifications.
- Phase 12, hosted project: store `jobs_url` and `jobs_secret` in Supabase Vault, and the same secret as `JOBS_SECRET` for the functions. Until then no refunds are sent there.
- Phase 12, hosted project: never add `net`, `cron` or `vault` to the exposed schemas. The jobs key passes through a `pg_net` table.
- Later: a small photo on each trip row (docs/13, 24 Dec).
- Phase 8: with the test account, check that a refund keeps our `merchant_note` and what refund messages contain (docs/13).
- Later: `search_listings()` could return `is_sample`, so the "Sample stay" label doesn't depend on the photo path (needs a migration and db-reviewer).
- `npm audit` (24 Dec): nothing high or critical, 20 moderate, all in build and test tools, none in the app on the phone (docs/11). Look again when Expo updates; never `npm audit fix --force`, which would move Expo off SDK 58.

## Waiting on the owner

- **Phase 12: start with [docs/launch/README.md](docs/launch/README.md), step 1.** Those are the slow ones: business, Paystack, lawyer, accountant, name.
- **Phase 12 phone check:** as a host with a paid booking, Hosting shows "Call" and the guest's name, and it opens the phone's dialler. On iPhone, tap Cancel when it asks: no "We couldn't start a call" should show (the same on a trip's Call button).
- **Try the whole app now: `npm run demo`** (Docker running, phone on the same Wi-Fi). Pretend payments, no accounts needed. Many phone checks below can be done this way. The Paystack test key is still needed before launch.
- **Phase 12, for the stores:** before each review, open the reviewer's account and pay for its booking; after, cancel it and close the account (docs/launch/store-listing.md, "For the reviewer").

- **Phase 2 phone checks** (Account tab, then Component gallery, on an Android phone and an iPhone):
  1. ₦ and "Ṣadé, Ọlá, Ẹ̀gbá" look right in every style, with no clipped tone marks.
  2. With the largest text size, every button, sheet, tab label and the booking bar still fits.
  3. With VoiceOver or TalkBack, each yellow part is one button, photo swipes say "Photo 1 of 3", the results sheet changes height, and calendar days say check-in and check-out.
  4. The price editor: the field stays above the keyboard and "Show 3 stays" can be reached.
  5. With reduced motion on, the marker and the results sheet change at once.

- **Phase 4 phone checks** (search server running on the Mac, `.env.local` pointing at it):
  1. Search "2 bedroom lekki under 150k", tap the yellow price, change it, and see new results.
  2. Scroll results past 20 stays; swiping and scrolling stay smooth on a low-cost Android phone.
  3. Each editor sheet scrolls, and its button stays visible with the keyboard up.
  4. Airplane mode, before and after opening the app, shows "You're offline…".
  5. With the largest text size and a screen reader, the sentence parts, "Change search" and the pencil button can all be reached.

- **Phase 3 Claude key and eval run (on hold until there is budget; the app works without it):**
  1. Sign in at platform.claude.com, set a monthly spending limit (for example $5), and create an API key.
  2. Add these three lines to `supabase/functions/.env` (create the file if it is missing; Git ignores it). Never paste the key into the chat.
     - `ANTHROPIC_API_KEY=` followed by the key
     - `SEARCH_DAILY_LIMIT=1000`
     - `IP_HASH_SALT=` followed by long random text (for example the output of `openssl rand -hex 32`)
  3. Tell Claude Code it is done. Claude Code then asks before each paid eval run (about 2 US cents).

- Keep Docker Desktop running while building. Disk space is tight (about 2.5 GB free on 23 Dec).
- **Phase 5 phone checks** (Expo Go, search server running on the Mac). 23 Dec: the owner's iPhone opens the app; Explore rows, search, the stay page and the map work. The List button covered the map's count line; fixed. Still to try: checks 2, 4 and 5 below, and Android (its Expo Go fails with "Failed to download remote update"; update Expo Go to the SDK 58 version and clear its storage).
  1. Open a stay from a search with dates: the total and "Book 25–27 Dec" show, and "Matches your search" lists what you asked for.
  2. Open the dates sheet: taken nights are crossed out, and a stay with a 2-night minimum won't end after 1 night.
  3. In Results tap Map: pins show prices, close pins group, the sheet pulls up, and after moving the map "Search this area" finds stays there.
  4. Airplane mode on an open stay shows "You're offline…".
  5. With the largest text and a screen reader: Back is read first, "Read more" appears when the description is cut.
- **Phase 5 development build (owner, when ready):** an Expo account (free), and two Google Maps keys restricted to the app. Until then the app runs in Expo Go, where iPhones show Apple Maps.
- Later: a free Supabase account for the hosted staging database.
- **Phase 6 sign-in, now:** only email codes. Google and Apple sign-in need a Google Cloud project and an Apple Developer account (paid). If and when you want them, Claude Code will list the steps. On iPhones, Apple sign-in must be offered wherever Google is.
- **Phase 7, Paystack test keys:** put `PAYSTACK_SECRET_KEY` (starts `sk_test_`) in `supabase/functions/.env`, never in the chat. In the Paystack dashboard, leave "customer pays the fees" off. Then pay with Paystack's test card on your phone: the status screen should say "Payment received". Paystack's own payment message (the webhook) can only reach the server once it is online (a hosted project); until then the app asks Paystack itself.
- **Phase 8 phone checks** (after the test keys): cancel a paid booking and see one refund in Paystack's test dashboard, even when tapping twice; open a confirmed trip in airplane mode; Open in Maps and Call; VoiceOver or TalkBack reads the refund before the cancel button. Also: more than an hour after last using the app, turn on airplane mode, close it fully and open a confirmed trip; tap the final cancel button and cut the network at once; the largest text size on Trips; pay for a hold opened from Trips and see "Payment received" stay on screen.
- **Phase 9 phone checks:** two phones chat live (one signed in as a host); write a message in airplane mode, close the app, reopen it with a connection and see it arrive once; on Android, the keyboard doesn't cover the message box; report and block; VoiceOver or TalkBack reads new messages.
- **Phase 9 push:** can't work in Expo Go. When you are ready: a free Expo account (for a project id), then a development build. Android also needs a free Firebase project; iPhone needs a paid Apple Developer account. Then check: the question comes only after a first message or booking, a tap opens the right chat (also with the app fully closed), and nothing arrives after signing out. Also sign out in airplane mode, reopen the app with a connection, and check nothing more arrives. Turn on Expo's "enhanced push security" (`EXPO_ACCESS_TOKEN`) before launch.
- **Phase 9 emails:** built and turned off (owner, 24 Dec: no domain yet). To turn on: a web domain and a free Resend account, then `RESEND_API_KEY` and `EMAIL_FROM` in the Edge Function secrets, never in the chat.
- **Phase 11 checks that need you:** app start time on a mid-range Android phone (needs a development build), the paid search test (needs budget), and the load test on the hosted project once it exists.
- **Phase 11 phone checks:**
  1. Largest text size on Results, Trips, Saved and Hosting: the stays can still be reached.
  2. Airplane mode: tap a heart, save your name, block a night, change a search, and tap "Try again" on Explore. Each says you're offline.
  3. Lose the connection while scrolling Results: the stays stay, and "Try again" is under them. Photos that failed come back with the connection.
  4. On a slow connection, the stay page says "Getting the total" before the price.
  5. On a small phone, the map's pins can be tapped and don't flicker.
  6. Force a crash in a development build: the crash screen shows and is read out.
- **Phase 10 phone checks:** sign in with an account that has the host role (docs/runbook.md, "Add a host"): Hosting shows on Account; block two nights, see them crossed out on the stay page, and open them again; VoiceOver or TalkBack says booked and blocked; the largest text size on the calendar.
- **Support contact:** the app says "Contact support" from check-in day, and "Contact us" on Hosting. It needs a real phone, WhatsApp or email to show.
- **Phase 7 phone checks** (after the test keys): pay with a test card and see "Payment received"; close the Paystack page without paying and see "Not paid yet" after a minute; turn on airplane mode on the status screen; on Android, check the return from Paystack opens the status screen once, not twice; with VoiceOver or TalkBack, hear a price change and a phone number error; the largest text size on check-and-pay.
- **Before launch (security review):** consider a CAPTCHA on sign-in, so nobody can make the app email codes to many addresses.
- **Phase 6 hosted settings (when the hosted project exists):** turn on "Secure email change" and "Secure password change", with passwords of at least 8 characters (the store reviewer's account has one); set the email code to last 10 minutes (`otp_expiry` 600; the hosted default is an hour, and the app and email say 10 minutes), and set up an email sender of your own, since Supabase's built-in one sends only a few emails an hour.
- **Phase 6, help, terms and privacy:** the Account tab needs the WhatsApp support number (docs/13 chose a WhatsApp line) and web addresses for the terms and privacy policy (docs/12). Host accounts can't be deleted in the app; their message says "Contact the Homely team", which needs that contact.
- **Phase 6 phone checks** (Account tab, Sign in; codes arrive in the Mac's test inbox at http://127.0.0.1:54324):
  1. Sign in with any email, type the code, give a first name, and land back on Account.
  2. With the keyboard up and the largest text size, "Sign in", "Send a new code" and "Use a different email" can all be reached.
  3. Close the sheet while "Sign in" is spinning (X, swipe down, Android back): you stay where you were.
  4. With VoiceOver or TalkBack, "We sent a 6-digit code…" is read out after "Email me a code".
  5. Quick double tap on "Sign in" on Trips opens one sheet.
  6. Signed out, tap a heart in Results: sign in, and you're back on Results with the heart filled. The stay is in the Saved tab.
  7. In Saved, tap a heart off: the stay leaves the list. Pull down to refresh.
  9. In Account, with the largest text: a long email wraps, and "Save name" stays above the keyboard. A name like "Adébáyọ̀" saves and shows correctly.
  8. In Account, change your name and tap Save name. Then Delete account: it asks first; "Delete account" signs you out and says it's done. (Needs the local function server running, which Claude Code starts.)

## Known problems

- **Before any hosted database (Phase 5):** check the hosted project's "expose new tables" setting matches `supabase/config.jsonc`.
- Database tests: run `npm run db:start` and `npm run seed` first. Use `supabase db diff --schema public` only after `npm run db:reset`.
- Phase 4: set `sample` on `StayCardData` in the one function that turns a listing into a card, with a test, so a sample stay always shows its label. Short sentence parts such as "pool" are under 48 wide, so "Change search" is always shown.
- Phase 5: price pins draw only. Taps and the screen reader label go on the map Marker. Check that the iOS sheet doesn't double the bottom space below the home bar.
- Offline and error states on the tabs come with real data, from Phase 4 on.
- Phase 4: the app shows its own wording for `used_fallback`, `search_unavailable` and the covered-city buttons for `place_not_covered` (docs/13, 23 Dec).
- Before the hosted search goes live (Phase 5): check which `x-forwarded-for` entry the hosted gateway adds, so the per-address limit can't be dodged.
- App icon and splash image are still the Expo starter pictures.
