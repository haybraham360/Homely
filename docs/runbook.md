# Runbook for operators

What our own team does by hand in version one. Run the database steps in the Supabase SQL editor of the right project. **Check the project name at the top of the page first.** Never paste a guest's or host's details into a chat or ticket.

## Add a host

1. Ask the host to sign in to the app once with their email and enter their first name.
2. Give them the host role:

   ```sql
   insert into user_roles (user_id, role)
   select id, 'host' from auth.users where email = 'host@example.com';
   ```

   It should say one row was added. None means that email has never signed in.
3. "Hosting" now shows on their Account tab.

Operators are added the same way, with `'operator'`. Give that role only to our own team: it can read every booking and address.

## Load stays

You need a spreadsheet saved as CSV, and a photo folder next to it.

1. Get the column names: `npm run -s import:stays -- --template > stays.csv`. Fill in one row per stay.
2. Put the photos in `photos/<external_ref>/`. Each needs a long side of 1,200 pixels or more. JPEG, PNG and WebP work; iPhone HEIC files must be exported as JPEG first.
3. Check it: `npm run import:stays -- --file stays.csv --dry-run`. It lists every problem by row and saves nothing.
4. Load it: the same command without `--dry-run`. If any row has a problem, no stay is saved.

| Column | What to write |
|---|---|
| `external_ref` | Our own name for the stay, such as `ikoyi-001`. **Never change it later:** it is how an update finds the stay |
| `host_email` | The host's sign-in email. They need the host role first |
| `area_slug` | The area's `slug` in `data/places.json` |
| `property_type` | apartment, house, duplex, studio, penthouse, villa, guesthouse or hotel_room |
| `nightly_price_naira`, `cleaning_fee_naira` | Whole naira. An empty cleaning fee means none |
| `power` | `power_24_7`, `generator` or `inverter_solar`, with `;` between them. Or `grid_only` |
| `tags` | Other slugs from `data/tags.json`, with `;` between them |
| `pets_allowed`, `events_allowed`, `smoking_allowed` | yes or no |
| `check_in_time`, `check_out_time` | Empty means 14:00 and 11:00. Check-out can be 12:00 at the latest |
| `min_nights`, `max_nights` | Empty means 1 and 28 |
| `exact_lat`, `exact_lng` | From Google Maps. Guests see a point 200 to 400 metres away until they book |
| `proof_of_permission` | What we saw that shows the host may let the place. No ID or document numbers |
| `consent_date`, `checked_by` | The day the host agreed in writing, such as 2026-12-24, and who on our team checked it |
| `photo_1`, `photo_1_words` … | The file name, and what the photo shows. At least 5, at most 20. The first is the cover |

Loading the same file twice changes nothing. To change a stay, edit its row and load it again. A published stay stays published, and bookings already made keep their price.

**For a hosted project**, set `HOMELY_SUPABASE_URL` and `HOMELY_SUPABASE_SECRET_KEY` for that one terminal window, and add `--project <its name>`. Without the matching name, the import refuses. Close the window afterwards. The spreadsheet holds addresses and phone numbers: keep it private, and never put it in Git.

## Check and publish

New stays are drafts. Only the host and operators can see them.

1. Get the link: `select title, 'homely://stay/' || id from listings where external_ref = 'ikoyi-001';`
2. Open it on a phone signed in as an operator. Check the photos, words, price, rules and map.
3. Publish: `select publish_listing('ikoyi-001');`

To stop new bookings for one stay: `update listings set status = 'paused' where external_ref = 'ikoyi-001';` Bookings already made are kept. `publish_listing` brings it back.

To stop all new bookings: `update app_settings set bookings_enabled = false;` Set it to `true` to start again.

## Pay hosts

Every day, after check-in time:

1. See who is due:

   ```sql
   select b.code, b.check_in, l.title, h.first_name, p.amount_kobo / 100 as naira
     from payouts p join bookings b on b.id = p.booking_id
     join listings l on l.id = b.listing_id join profiles h on h.id = p.host_id
    where p.status = 'due' and b.status in ('confirmed', 'completed')
      and b.check_in <= (now() at time zone 'Africa/Lagos')::date
    order by b.check_in;
   ```
2. Check that the guest arrived and nothing is in dispute.
3. Pay from the Paystack dashboard, with the booking code as the reason.
4. Straight after, record it with Paystack's transfer reference: `select mark_payout_paid('A1B2C3D4', 'TRF_...');`

It answers with the amount in kobo. `payout_not_due` means it was already paid, was cancelled, or check-in hasn't come. **Look before paying again.** The host sees the note's booking as paid, not the note.

**A guest cancelled late:** the payout says `withheld`. How much the host gets is still to be decided (docs/13). Until then, ask the owner.

## Cancel for a host

Hosts have no cancel button. The guest gets everything back.

```sql
select cancel_booking(
  (select id from bookings where code = 'A1B2C3D4'),
  (select id from auth.users where email = 'you@our-team.example'));
```

Use your own operator email. The answer is the refund in kobo. It is sent within minutes, and the guest is told. Call the guest too if check-in is near.

**If the host was already paid**, cancelling still refunds the guest, and the payout stays `paid`. Agree with the host how the money comes back, and write it down.

## When a warning says `operator_needed`

The database log gets this every hour while something is wrong. It holds counts only.

| Name | What it means | What to do |
|---|---|---|
| `refunds_not_sent` | A refund has waited over 30 minutes | Check that the scheduled jobs run and Paystack works. Don't refund by hand yet: it could go twice |
| `refunds_needing_attention` | Paystack wants the guest's bank details, or we couldn't tell whether a refund went out | Open the payment in the Paystack dashboard. Look for the refund before doing anything |
| `refunds_unfinished` | Sent over 14 days ago and not finished | Ask Paystack support, with the payment reference |
| `refunds_failed` | Paystack said it failed, in the last 7 days | See why in the dashboard, then arrange it with the guest |
| `paid_out_then_cancelled` | A booking was cancelled after its host was paid | See "Cancel for a host" |

To find the bookings:

```sql
select b.code, r.status, r.amount_kobo / 100 as naira, r.created_at, p.reference
  from refunds r join payments p on p.id = r.payment_id join bookings b on b.id = p.booking_id
 where r.status in ('requested', 'processing', 'needs_attention', 'failed') order by r.created_at;
```
