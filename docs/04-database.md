# 4. Database

`docs/reference/schema.sql` is the source of truth. It has been run in full, with 54 behaviour checks, on PGlite, an embedded build of Postgres. It has **not** been run on Supabase itself, so check in Phase 1 that its extensions and default permissions behave the same there.

## Tables by purpose

| Purpose    | Tables                                                                                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings   | `app_settings` (always one row), `tax_rules`                                                                                                                            |
| People     | `profiles`, `user_roles`, `push_tokens`, `user_blocks`                                                                                                                  |
| Search     | `places`, `tags`, `calendar_events`, `search_logs`, `rate_limits`                                                                                                       |
| Running it | `app_crashes`, `operator_alerts` (what operators have been told)                                                                                                        |
| Stays      | `listings`, `listing_private`, `listing_vetting` (proof of permission, consent date, who checked; operators only), `listing_photos`, `listing_blocks`, `saved_listings` |
| Bookings   | `bookings`, `payments`, `payment_events`, `refunds`, `payouts`                                                                                                          |
| Messages   | `conversations`, `messages`, `reports`                                                                                                                                  |

## Ideas to keep

- **Double booking is impossible in the database.** An exclusion constraint on `bookings` rejects overlapping dates for a stay, whatever the app does.
- **Dates are half-open.** A stay from the 25th to the 27th uses the nights of the 25th and 26th. Another guest can check in on the 27th.
- **Prices are copied onto the booking.** Later price changes never alter it.
- **The exact address lives in its own table**, so no listing query can leak it.
- **Roles live in their own table** that people can't write to, so nobody can make themselves an operator.
- **Holidays and tags are data**, so changes don't need an app update. The tag lists in `search-contract.ts` must match the `tags` table. Add a test for that.

## Who can do what

| Data                                  | Signed out | Guest                         | Host                                                        | Operator                |
| ------------------------------------- | ---------- | ----------------------------- | ----------------------------------------------------------- | ----------------------- |
| Published stays, photos               | Read       | Read                          | Read, plus own drafts                                       | Read                    |
| Exact address, phone                  | No         | Only with a confirmed booking | Own stays                                                   | Read                    |
| Guest's phone                         | No         | Own                           | Paid bookings, until the stay ends or the guest blocks them | Read                    |
| Bookings                              | No         | Own                           | Own stays, once confirmed                                   | Read                    |
| Payments, refunds                     | No         | Own, read only                | No                                                          | Read                    |
| Payouts                               | No         | No                            | Own, read only                                              | Read                    |
| Messages                              | No         | Own conversations             | Own conversations                                           | No                      |
| Settings, search logs, payment events | No         | No                            | No                                                          | Supabase dashboard only |

Functions that create, confirm or cancel bookings can be called only by Edge Functions using the secret key. Never grant them to `authenticated`.

## Functions

| Function                                              | Called by                           | Purpose                                        |
| ----------------------------------------------------- | ----------------------------------- | ---------------------------------------------- |
| `search_listings`                                     | search function only, never the app | Filter and rank                                |
| `quote_booking`                                       | app, search                         | The only place prices are worked out           |
| `tax_rate_bps`                                        | the two above                       | Active tax for an area                         |
| `is_available`                                        | app, search                         | Check dates                                    |
| `unavailable_nights`                                  | app                                 | Taken nights for the stay calendar, dates only |
| `refund_rules`                                        | app, signed out                     | The refund cut-offs the stay page shows        |
| `create_booking`, `confirm_payment`, `cancel_booking` | Edge Functions                      | Booking changes                                |
| `expire_holds`, `complete_stays`                      | jobs                                | Housekeeping                                   |
| `start_conversation`, `mark_read`, `block_dates`      | app, signed in                      | Small safe actions                             |
| `hit_rate_limit`                                      | Edge Functions                      | Limits                                         |

## Seeding

- Load `places`, `tags` and `calendar-events` everywhere, including production. Load `sample-listings.json` only outside production, and make the script refuse if the project is production.
- `host_key` in the sample file maps to four sample hosts. `private` goes to `listing_private`.
- Coordinates in `places.json` are approximate area centres. Good enough for "near", not for directions.
- 2027 Sallah dates are estimates, marked `is_tentative`. Correct them when announced.
- The sample stays use free stock photos (CC0) from `data/photos/`. `data/sample-photos.json` says which stay uses which and where each came from. They are not photos of real Nigerian stays, and their words say so. A pool, kitchen or games table is only shown on a stay that has one.

## Migrations

One change per file, named for what it does. Never edit one that has been applied. Every new table needs row level security, explicit grants, and a test that the wrong person is refused. New functions are callable by everyone by default, so revoke first and then grant.
