# 5. Server functions

All are Supabase Edge Functions. Each checks its input with Zod.

**Errors** always look like `{ "error": { "code": "dates_unavailable", "message": "…" } }`. The app shows its own wording for each code from docs/06, never the server's message.

| Function | Who calls it | `verify_jwt` |
|---|---|---|
| `search` | Anyone | off, checks the publishable key itself |
| `create-booking` | Signed in | off, checks the publishable key and reads the person from their session itself (docs/13) |
| `check-payment` | Signed in | off, as `create-booking` (docs/13) |
| `cancel-booking` | Signed in | off, as `create-booking` (docs/13) |
| `delete-account` | Signed in | off, checks the publishable key and reads the person from their session itself (docs/13) |
| `payment-return` | Browser, after Paystack | off, public |
| `paystack-webhook` | Paystack | off, checks the signature |
| `jobs` | Scheduler | off, checks a named secret key |

The person's id always comes from their verified session, never from the request body.

## search
Request and response: `SearchRequest` and `SearchResponse` in the contract. Uses the caller's session if there is one, only for rate limits.
Errors: `rate_limited`, `invalid_request` (also a missing or wrong key, 401), `search_unavailable` (500, see docs/13).

## create-booking
**In:** `{ listing_id, check_in, check_out, guests, expected_total_kobo }`
1. Rate limit: 10 per hour per person.
2. `create_booking()` holds the dates for 15 minutes.
3. If the total differs from `expected_total_kobo`, return `price_changed` with the new total. The hold stays.
4. Insert a `payments` row with a new reference like `homely-<uuid>` (Paystack allows only letters, digits, `-`, `.` and `=`; see docs/13).
5. Start the Paystack transaction. See docs/08.

**Out:** `{ booking_id, hold_expires_at, total_kobo, authorization_url }`
**Errors:** `dates_unavailable`, `price_changed` (with `total_kobo`), `invalid_dates`, `invalid_nights`, `too_many_guests`, `own_listing`, `listing_unavailable`, `bookings_paused`, `payment_unavailable`, `rate_limited`, `not_signed_in`, `invalid_request`. `verify_jwt` off (docs/13).

## check-payment
Added in Phase 7 (docs/13). The payment status screen calls it so a booking is confirmed even if the webhook never arrives.
**In:** `{ booking_id }`. For the session person's own booking only, runs `settlePayment()` on up to 3 unpaid payments from the last two days, newest first, stopping once one confirms. Rate limit: 60 per hour per person.
**Out:** `{ checked }`. The app then reads the booking itself. **Errors:** `booking_not_found` (also someone else's booking), `rate_limited`, `not_signed_in`, `invalid_request`, `unavailable`

## paystack-webhook
See docs/08. Returns 200 once the event is handled or was already handled, 401 for a bad signature, 500 if handling failed so Paystack tries again. Also 400 for a signed body that isn't an event, 413 for a body over 256 KB. `verify_jwt` off (docs/13).

## payment-return
Sends the browser to `homely://trip/{booking_id}?from=payment` with a redirect and a one-line text fallback (no HTML page on Supabase's default domain, docs/13). It changes nothing. `verify_jwt` off.

## demo-pay
The online demo only; answers `demo_off` everywhere else (docs/13). **In:** `{ reference, answer? }`, where `answer` is `yes` or `no`; without it, only looks. A payment can be answered for a day. **Out:** `{ status, amount_kobo, callback_url }`. It confirms nothing. `verify_jwt` off; it checks the publishable key.

## cancel-booking
**In:** `{ booking_id, preview: true }`, or `{ booking_id, preview: false, expected_refund_kobo }` to cancel. If the refund is no longer the one shown, `refund_changed` and nothing is cancelled. With `preview`, return the refund without cancelling. Put that calculation in one SQL function that `cancel_booking()` also uses, so the two can't disagree.
Only the guest or an operator. Rate limit: 30 per hour per person.
**Out:** `{ refund_kobo, status }`. **Errors:** `cannot_cancel`, `refund_changed`, `booking_not_found` (also someone else's), `rate_limited`, `not_signed_in`, `invalid_request`, `unavailable`

## delete-account
See docs/10. **Errors:** `has_upcoming_booking`, `host_contact_support`

## jobs
Called with `{ job }` by `pg_cron` and `pg_net`, with the key kept in Supabase Vault (`jobs_url`, `jobs_secret`) and sent as `x-jobs-key`; the function compares it with `JOBS_SECRET`. The jobs that are only SQL are scheduled directly in the database (docs/13).

| Job | How often | What it does |
|---|---|---|
| `expire-holds` | 1 minute | `expire_holds()`. Can run directly in SQL |
| `reconcile-payments` | 5 minutes | Verify payments still `initialized` after 10 minutes, for up to 3 days |
| `send-refunds` | 5 minutes | Send refunds still `requested` |
| `send-notifications` | 1 minute, and at once when something is queued | Send queued pushes and emails (docs/09) |
| `queue-checkins` | Daily, 10:00 Lagos | Queue "check-in tomorrow". Runs directly in SQL |
| `complete-stays` | Daily, 12:00 Lagos | `complete_stays()` |
| `clean-up` | Daily | Delete search logs over 90 days, old rate limits, stale push tokens |

Every job must be safe to run twice at once.
