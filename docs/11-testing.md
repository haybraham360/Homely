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
- Late payment: confirmed if dates are free, refunded if taken.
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
