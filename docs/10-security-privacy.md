# 10. Security and privacy

## Secrets

| Value                                                               | Where                                             |
| ------------------------------------------------------------------- | ------------------------------------------------- |
| `EXPO_PUBLIC_SUPABASE_URL`, publishable key                         | App. Safe to be public                            |
| Google Maps keys                                                    | App. Restrict to our app ids and to the Maps SDKs |
| Supabase secret key, Claude key, Paystack secret and webhook secret | Edge Function secrets only                        |
| Anything else                                                       | Never in Git, chat, logs or screenshots           |

If a secret leaks, replace it first and investigate second.

## What could go wrong

| Risk                                  | Protection                                                    |
| ------------------------------------- | ------------------------------------------------------------- |
| Someone changes the price in the app  | Price comes from SQL. The app's number is only compared       |
| Fake "payment succeeded" call         | Signature check, then reading it back from Paystack           |
| Two people book the same dates        | Exclusion constraint                                          |
| Finding out where a host lives        | Address in a separate table. Public location is moved         |
| Reading other people's chats          | Row level security, plus a test as a third person             |
| Someone makes themselves an operator  | No write access to `user_roles`                               |
| Instructions hidden in a search       | Claude can only fill in filters                               |
| Running up the Claude bill            | Rate limits, a daily limit, and a spending cap on the account |
| Host asks for payment outside the app | Warning in chat, report button                                |
| Fake stays                            | Operators check every stay before import                      |

## Approximate location

At import, move the public pin 200 to 400 metres in a random direction, once, and store it. Don't recalculate it, because averaging many random points would reveal the real one. The import must not print exact locations. One host's stays in one building share a pin, for the same reason: several random pins around one place would reveal it. Another host's stay gets its own, or anyone who knows the first address would know the second.

## Personal data

- Collect only: email, first name, optional last name and photo, phone at first booking, bookings, messages.
- **Sent to Claude:** the search text, today's date, our public lists. Never a name, email, id or location. Tell people not to put personal details in the box, and say in the privacy policy that searches are processed by Anthropic.
- **On the phone:** confirmed trips that haven't ended, with the address, how to get in and the host's phone, so they open with no network. Deleted when the stay ends or is cancelled, and when the sign-in ends. Not included in Android backups.
- **A guest's phone:** the host sees it only for a paid booking, from `host_bookings()`, until noon on check-out day (midnight at the latest), it is cancelled, or the guest blocks the host. The app doesn't store it on the host's phone, but a call stays in their call history.
- **From hosts, for each stay:** the address, exact place, how to get in, a contact phone, what we saw as proof of permission, the day they agreed, and who checked. The last three are for operators only. Deleted when the host leaves (docs/runbook.md).
- **Crash reports:** the kind of error, which screen (never which stay, trip or chat), the app version, iPhone or Android, and where in our own code. Never the error's message, the person or anything typed. In our own database for 90 days, read only by our team. Anyone can send one, so new kinds are limited to 20 an hour and 500 in all; when full, the one not seen for longest makes room.
- **Kept:** search logs 90 days with no person attached. Booking and payment records for as long as Nigerian tax and accounting rules require. Ask the accountant.
- Nigeria's data protection law applies. Before launch, get advice on registering with the Nigeria Data Protection Commission, a lawful basis for each use, and sending data outside Nigeria.

### In the web version

- The sign-in stays in the browser until signing out. Everything else the app keeps (trips with their address, recent searches, unsent messages) is in the tab's own storage and goes when the tab is closed, as the computer may be shared.
- Map pictures come from OpenStreetMap, so it sees each visitor's internet address and the area they look at. The map only ever shows the approximate spot.
- The hosting must use https (with HSTS), its own address rather than a folder on a shared one, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a `Content-Security-Policy` with `frame-ancestors 'none'`, scripts from itself only, and only Supabase and OpenStreetMap besides.

## Deleting an account

1. Refuse if there is an upcoming confirmed booking, and say to cancel or finish it first. Hosts contact support.
2. Remove name, phone, photo, saved stays, push tokens and blocks. Set `deleted_at`.
3. Keep booking and payment records without the name. Show "Deleted user" in old chats.
4. Soft-delete the sign-in with Supabase's admin method and end all sessions. A hard delete would fail because bookings point to the profile. Check that the email is no longer readable and that the person can sign up again. Supabase's own sign-in log (`auth.audit_log_entries`) holds emails too: `forget_sign_ins()` clears that person's lines, and `clean_up()` everyone's after 90 days.
5. Revoke Apple tokens if they used Sign in with Apple.

Apple requires apps with accounts to let people start deletion inside the app: https://developer.apple.com/support/offering-account-deletion-in-your-app

## Before every release

Do a security review. Check for secrets in the built app, run a dependency audit, run Supabase's security advisor, and rerun the access tests. The advisor may flag the `public_profiles` view. That is deliberate: it exposes only first name and photo, and only of hosts, the person asking, and people they are talking to.
