# 9. Messages and notifications

## Messages

- One conversation per guest and stay, started by the guest with `start_conversation()`.
- Text only in version one. No photos or files.
- Live updates through Supabase Realtime on `messages`, using the reader's own access rules. Add the table to the Realtime publication in a migration, and test that a third person receives nothing.
- After reconnecting, fetch anything missed. Don't rely on live updates alone.
- Create the message id on the phone, so a retry can't send it twice. Order by `created_at`, then `id`.
- Limit: 30 messages a minute per person, enforced in the database.
- If a message contains a phone number, email or bank details before a booking, let it through and show the sender: "Keep payment on Homely so you're covered if something goes wrong."

## Report and block

- **Report** a stay or conversation with a reason. Operators see it in the dashboard and aim to act within 24 hours.
- **Block** stops messages both ways, and hides a guest's phone from a host they block. It doesn't cancel a booking, so say that when it happens and offer support.
- App stores expect both of these in apps where people message each other.

## Notifications

| Event | Guest | Host |
|---|---|---|
| Booking confirmed | Push and email | Push and email |
| New message | Push | Push |
| Payment refunded | Push and email | |
| Booking cancelled | Push and email | Push and email |
| Check-in tomorrow | Push | Push |

Operators get their own push and email when something needs them (docs/runbook.md, "When a warning says operator_needed").

- Ask for permission only after the first booking or first message, with a sentence on why.
- Push text must not include the message, address or amount: "New message from Tobi".
- Use Expo's push service. Delete a token when Expo says the device is not registered.
- Send from the server after the change is saved. A failed notification must never undo a booking.
- Email needs a provider and a domain. Pick one in Phase 9 and record it in docs/13. Supabase's built-in email is only for testing.
- Push needs a development build. Don't test it in Expo Go.
