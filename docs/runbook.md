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

You need a spreadsheet saved as CSV, and a photo folder next to it. **Keep both outside the project folder**, such as in `~/homely-stays/`: they hold addresses, phone numbers and original photos, and the project is public on GitHub.

1. Get the column names: `npm run -s import:stays -- --template > ~/homely-stays/stays.csv`. Fill in one row per stay.
2. Put the photos in `photos/<external_ref>/`. Each needs a long side of 1,200 pixels or more. JPEG, PNG and WebP work; iPhone HEIC files must be exported as JPEG first.
3. Check it: `npm run import:stays -- --file ~/homely-stays/stays.csv --dry-run`. It lists every problem by row and saves nothing.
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

A photo you take out of the row is deleted from our store when you load the file again. Copies already on phones or in caches can last longer.

**For a hosted project**, give the address and secret key to that one terminal window. `read -rs` keeps the key off the screen and out of the terminal's history:

```bash
export HOMELY_SUPABASE_URL=https://<project>.supabase.co
read -rs HOMELY_SUPABASE_SECRET_KEY    # paste the key, then press Enter
export HOMELY_SUPABASE_SECRET_KEY
npm run import:stays -- --file ~/homely-stays/stays.csv --project <project> --dry-run
```

Without the matching `--project`, the import refuses. Close the window afterwards.

## Check and publish

New stays are drafts. Only the host and operators can see them.

1. Get the link: `select title, 'homely://stay/' || id from listings where external_ref = 'ikoyi-001';`
2. Open it on a phone signed in as an operator. Check the photos, words, price, rules and map.
3. Publish: `select publish_listing('ikoyi-001');`

To stop new bookings for one stay: `update listings set status = 'paused' where external_ref = 'ikoyi-001';` Bookings already made are kept. `publish_listing` brings it back.

To stop all new bookings: `update app_settings set bookings_enabled = false;` Set it to `true` to start again.

## Pay hosts

One named person does this each day, after check-in time.

1. See who is due:

   ```sql
   select b.code, b.status, b.check_in, l.title, u.email as host_email, round(p.amount_kobo / 100.0, 2) as naira
     from payouts p join bookings b on b.id = p.booking_id
     join listings l on l.id = b.listing_id left join auth.users u on u.id = p.host_id
    where p.status = 'due' and p.started_at is null
      and (b.status = 'cancelled' or b.check_in <= (now() at time zone 'Africa/Lagos')::date)
    order by b.check_in;
   ```
2. Check that the guest arrived and nothing is in dispute. If something is, hold it (below).
3. **Start it:** `select * from start_payout('A1B2C3D4');` It answers with the amount and the host's email. It refuses if someone has already started.
4. Pay from the Paystack dashboard, with the booking code as the reason. Match the recipient to the host's **email**, never the first name.
5. When Paystack shows the transfer as **successful**, record it: `select mark_payout_paid('A1B2C3D4', 'TRF_...');`

| What happened | What to do |
|---|---|
| `payout_already_started` | Look for the booking code in Paystack's transfers. **Never send it again before looking.** If the money went, do step 5. If there is no transfer, reopen it |
| The transfer failed or was never sent | `select reopen_payout('A1B2C3D4', 'transfer failed');` If it answers `due`, start again. If it answers `withheld`, the booking was cancelled or refunded meanwhile: decide the share first ("A guest cancelled late") |
| The host sent the money back to us | Don't reopen it unless the host should be paid again. Write it down |
| `guest_was_refunded` | The guest got money back, so this amount is now too much. Hold it, then release the right amount |
| A dispute | `select hold_payout('A1B2C3D4', 'why');` The host sees "On hold" |
| The dispute is settled, the host gets something | `select release_payout('A1B2C3D4', 11000000, 'why');` with the amount in **kobo** (naira with two zeros added). It can't be more than the guest paid less what they got back |
| The dispute is settled, the host gets nothing | `select close_payout('A1B2C3D4', 'why');` A payout that is only held keeps warning us until it is released or closed |

**A host asks to change their bank account:** call them on the phone number we already have before changing it. Never act on a message alone.

### A guest cancelled late

The payout says `withheld` until someone decides the host's share. The rule is still the owner's to decide (docs/13), so ask each time. To see them, with any disputes still open:

```sql
select b.code, b.check_in, b.cancelled_at, p.note, round(b.total_kobo / 100.0, 2) as guest_paid
  from payouts p join bookings b on b.id = p.booking_id
 where p.status = 'withheld' and p.decided_at is null and p.started_at is null order by b.check_in;
```

A share is agreed: `release_payout` with that amount, then pay as above. Nothing is owed: `select close_payout('A1B2C3D4', 'no share: ...');` takes it off the list.

## Cancel for a host

Hosts have no cancel button. The guest gets everything back.

```sql
select cancel_booking(
  (select id from bookings where code = 'A1B2C3D4'),
  (select id from auth.users where email = 'you@our-team.example'));
```

**First look for the code in Paystack's transfers**, in case the host's money is already on its way.

Use your own operator email. The answer is the refund in kobo. It is sent within minutes, and the guest is told. Call the guest too if check-in is near.

**If the host was already paid**, cancelling still refunds the guest, and the payout stays `paid`. Agree with the host how the money comes back, and write it down.

**After the stay has ended** a booking can't be cancelled. To give money back, hold the payout first, then refund an amount in kobo:

```sql
select hold_payout('A1B2C3D4', 'why');
select refund_completed_stay('A1B2C3D4', 5000000);
```

**If the host was already paid**, skip the first line and only refund. Agree with the host how their part comes back.

This works once for each booking. If you held the payout, then release what the host should get, or close it if that is nothing.

## When a warning says `operator_needed`

Every operator is told by push and by email (once emails are on): when something starts, at most once an hour while there is more of it, and every 6 hours until it is put right. To get the push, sign in on a phone as an operator and turn notifications on. The alert names the problem and nothing else.

To see everything at once, run `select warn_operator();`. **Do this every day, even with no alert:** if our server is down or the jobs aren't set up, no alert can be sent. The database log also gets it every 15 minutes, with counts only.

| Name | What it means | What to do |
|---|---|---|
| `refunds_not_sent` | A refund has waited over 30 minutes | Check that the scheduled jobs run and Paystack works. Don't refund by hand yet: it could go twice |
| `refunds_needing_attention` | Paystack wants the guest's bank details, or we couldn't tell whether a refund went out | Open the payment in the Paystack dashboard. Look for the refund before doing anything. Once the guest has their money, record it: `select settle_refund_by_hand('<refund id>', 'TRF_...');` |
| `refunds_unfinished` | Sent over 14 days ago and not finished | Ask Paystack support, with the payment reference |
| `refunds_failed` | Paystack said it failed | Look in the dashboard for a later refund or transfer to this guest. If there is none, arrange it with them. Then record it: `select settle_refund_by_hand('<refund id>', 'TRF_...');` |
| `paid_out_then_cancelled` | A booking was cancelled after its host was paid | See "Cancel for a host" |
| `payouts_not_recorded` | A payout was started over a day ago and never recorded | See `payout_already_started` above |
| `payouts_to_decide` | A guest cancelled late, or a payout is held, and nobody has decided the host's share | See "A guest cancelled late" |
| `payments_stuck` | **Someone may have paid and have no booking.** Paystack told us about a payment over 30 minutes ago, and we have no paid record of it | The same day: see "A stuck payment" below |
| `payments_not_checked` | The job that reads payments back from Paystack isn't running | Check that the scheduled jobs run and Paystack works. In the Edge Function logs, look for the `paystack_...` names under "A stuck payment" |
| `jobs_not_set_up` | The database doesn't know our server's address or key, so no refund is sent and no payment is checked | Add `jobs_url` and `jobs_secret` to Supabase Vault |

New kinds of crash are reported on their own, once a day at 08:00, as `app_crashes`. If the log says `app_crashes_dropped`, more came in than we keep. To look, run `select * from app_crashes order by last_seen desc;` and pass it to whoever looks after the code.

To find the bookings behind a refund warning:

```sql
select r.id, b.code, r.status, round(r.amount_kobo / 100.0, 2) as naira, r.created_at, p.reference
  from refunds r join payments p on p.id = r.payment_id join bookings b on b.id = p.booking_id
 where r.status in ('requested', 'processing', 'needs_attention', 'failed') order by r.created_at;
```

### A stuck payment

```sql
select coalesce(e.payload #>> '{data,reference}', e.body_sha256) as reference, min(e.created_at) as since
  from payment_events e
 where e.event = 'charge.success' and e.handled_note is null
   and not exists (select 1 from payments p where p.reference = e.payload #>> '{data,reference}'
                      and (p.status = 'succeeded' or p.settled_by_hand_at is not null))
 group by 1 order by 2;
```

Look in the Edge Function logs. The first two names below come with the reference. The others don't, so look for them at about the time the query shows. **If you can't tell which it is, don't refund.**

| Name in the logs | What it means | What to do |
|---|---|---|
| `payment_amount_mismatch` | The amount paid isn't the amount we asked for | Give it back by hand (below), and tell whoever looks after the code |
| `payment_unknown_reference` | We have no record of this payment | Find who paid in Paystack, and give it back by hand (below) |
| `webhook_charge_without_reference` | Paystack's message didn't name the payment | Look in Paystack for a payment at that time. If it isn't ours, only do step 1 below |
| `webhook_charge_not_yet_verified`, `webhook_failed`, `webhook_bad_signature` | We couldn't check or record the payment | **Don't refund.** Fix the cause. Our server then books the stay or sends the refund by itself |
| `paystack_not_set_up`, `paystack_test_key_refused`, `paystack_live_key_refused` | The Paystack key is missing or is the wrong kind | **Don't refund.** Correct the key, and the same happens |

If a payment is still listed an hour after the fix, or is over 3 days old, our server has stopped trying: give it back by hand. If Paystack shows it as reversed, the guest already has their money: do only step 1.

To give a payment back by hand, **in this order**:

1. `select settle_payment_by_hand('homely-...', 'refunded from the dashboard');` From then on we never turn this payment into a booking or refund it ourselves. If it answers `payment_already_recorded`, stop: it is already a booking or a refund of ours. If it answers `payment_not_reported`, check the reference: Paystack never told us about that one. Only if you can see it as paid in Paystack, add `, true` before the last bracket.
2. Refund it from the Paystack dashboard, and tell the guest.

## When a host leaves

1. Pause their stays, and cancel or finish the bookings still to come.
2. Pay or settle every payout.
3. Delete their photos: in the Supabase dashboard, Storage, `stay-photos`, delete the folder `stays/<external_ref>`.
4. Clear what we no longer need, for each stay:

   ```sql
   delete from listing_vetting where listing_id = (select id from listings where external_ref = 'ikoyi-001');
   delete from listing_private where listing_id = (select id from listings where external_ref = 'ikoyi-001');
   ```

Bookings and payouts are kept for the tax records.
