# 11. Testing

| Kind | Tool | Runs |
|---|---|---|
| Unit: resolver, sentence, money, dates | Vitest or Jest | Every check |
| Database: rules and functions | Supabase local database | Every check |
| Edge Functions, with Claude and Paystack faked | Deno test | Every check |
| Components | React Native Testing Library | Every check |
| Search quality, real model | `npm run evals` | When search changes |
| Whole journeys | Maestro on a development build | Before release |

Never call real Claude or Paystack in the automatic checks.

## Database
- Overlapping bookings are refused. Back-to-back ones are allowed.
- **Two connections** booking the same dates at the same moment: exactly one wins. (The checks already run used one connection, so this is still to prove.)
- Expired holds don't block dates. Blocked dates can't be booked.
- Wrong amount or wrong currency never confirms.
- The same payment twice confirms once. A second payment for a confirmed booking needs a refund.
- Late payment: confirmed if dates are free, refunded if taken or if check-in day has passed.
- Refund amounts at 6, 5, 4, 2, 1 and 0 days before check-in.
- Signed out, guest, other guest, host, other host, operator: one test for each table and function they must be refused.
- `total_kobo` from `search_listings()` equals `quote_booking()` for every sample stay, with and without an active tax rule.
- Sample stays disappear when the setting is off, in search, stay pages, quotes, booking and chat.
- Tags in the contract match the `tags` table.

## Search, without Claude
- Every row in the "Resolving details" table in docs/03.
- Loosening order, and the things that must never loosen.
- The sentence matches the filters. Try no place, many amenities, and dates across two years.
- Home rows, changing filters and paging make no Claude call.
- Timeout, refusal, cut-off answer, wrong capital letters and bad JSON all end in the fallback.

## Payments
- Good, bad, old and missing signatures.
- The same event twice, two events at once, and a refund event before the charge event.
- Webhook never arrives: the reconcile job confirms it.
- Paystack is down while starting: clear error, and the guest can try again.
- App closed, phone offline or back button pressed during payment.
- Cancel tapped twice: one refund.

## Dates
Set the phone to Lagos, London and Los Angeles. A stay on 25–27 December must show those dates everywhere. Test just before and after midnight in Lagos.

## Whole journeys
1. Search in Pidgin, edit the price, open a stay, sign in, pay with a test card, see the address.
2. Message a host, get a reply, book.
3. Cancel and see the refund.
4. Open a confirmed trip with no network.

## By hand on real phones
One low-cost Android phone, one iPhone. Slow network, largest text, screen reader, and a dropped connection in the middle of paying.

## Checks run by hand (Phase 11)

| Command | What it does | When |
|---|---|---|
| `npm run test:journeys` | Journeys 1 to 3 above, against the real local database, sign-in and functions. The payment is recorded without calling Paystack | After changing booking, messages or hosting |
| `npm run test:load` | 20 people searching without a pause, with a stand-in for Claude | After changing search |
| `npm run test:live` | Two people chatting live, and a third who gets nothing | After changing messages |
| `npm run test:zones` | The app's tests with the phone set to Lagos, London and Los Angeles. The usual tests use a zone far from Lagos | After changing dates |
| `npm run check:release` | Builds the release bundles, prints their size, and looks for development screens and secret keys. Takes about half a minute, or 4 minutes the first time | Before a release |

The first three need `npm run db:start`.

## Measured against the targets (24 December 2026)

| Target (docs/01) | Measured | Still to check |
|---|---|---|
| Search, middle: under 2.5 s on 4G | **Not yet measured for real.** On this computer our own part takes about 0.03 s for the middle search and 0.08 s for the slowest 5%, with 20 people at once | Real Claude times (`npm run evals`, needs budget), a real phone network, and the hosted server |
| Search, slowest 5%: under 6 s | **Not yet measured for real.** See above | The same |
| Search test cases right | Not measured | Needs budget for `npm run evals` |
| Opens to a search box in under 3 s | Not measured | A development build on a mid-range Android phone |
| Double bookings: zero | Zero, in tests with two connections at the same moment | Nothing |
| Paid but not confirmed or refunded within 1 hour: zero | Tests only. New payments are read back about every 5 minutes, and an operator is warned after 30 to 40 minutes | Paystack's test account |

The load test runs our search code directly, with a stand-in for Claude that waits a made-up time, so its totals (0.9 s middle, 2.2 s slowest 5%) say nothing about Claude or a phone network. With 20 people for 20 seconds: 390 searches, none failed. With 60 people for 10 seconds: 605, none failed.

With 3,000 stays, the database answered three heavy searches in 0.04, 0.05 and 0.11 seconds.

**The hosted functions server must be load tested too.** The one on this computer puts everyone through a single worker and restarts it under load, which held searches up for 5 seconds and more. Ours needs about 0.3 ms of processor time a search, so the hosted server's limits should be far away, but that is not proven until it is tried.

## Release checks (24 December 2026)

- **Bundle:** 6.3 MB each for Android and iPhone. No development screens or secret keys.
- **Dependency audit** (`npm audit --omit=dev`): no high or critical problems, 20 moderate. They all come from two packages used by the build and test tools, `glob` and `minimatch`. npm's fix would move Expo back to version 52, so it was not taken. Check again at each Expo update.
- **Supabase security advisor:** one finding, `public_profiles`, which docs/10 explains is deliberate. The schema check found no errors.
