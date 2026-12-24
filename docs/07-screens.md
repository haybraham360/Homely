# 7. Screens

Every screen also needs loading, error with a retry, and offline states.

## Tabs
Explore, Saved, Trips, Messages, Account. Unread count on Messages. Trips and Messages show a sign-in invitation when signed out.

## Explore
- Search bar stays at the top while scrolling. Tapping it opens Search.
- Below it, rows of stays that slide sideways. The next card always peeks in.
- Rows are fixed searches stored as `ResolvedFilters` and run with `search_listings()`. **They never call Claude.** Start with: free this weekend in the chosen city, room for the whole family, 24-hour power under ₦80,000, good for work trips, close to the water.
- Weekend rows use the next Friday to Sunday. Every row says which dates its totals are for when it is opened.
- Hide a row with fewer than three stays. Tapping its title opens Results with those filters as a sentence.
- City starts as Lagos and can be changed. Don't ask for the phone's location.
- Keep the last loaded rows, so the screen is never blank on a weak network.

## Search
- Opens from the bar with the keyboard up: question, large request box, helper line, three example requests that run when tapped.
- After the first search, show up to five recent searches above the examples. Keep them on the phone only, with a way to clear them.
- The box grows to five lines. The search button is disabled when it is empty. The keyboard must never cover the button.

## Results
- The search bar becomes the sentence bar. Tap a yellow part to edit it, or the space around it to type a change in the follow-up box.
- As the list scrolls, the bar shrinks to one line and grows back when scrolling up.
- Count and sort, then stays: swipeable photos, heart, title, area with the features that were asked for, then the full total. With no dates, show the nightly price.
- Floating Map button at the bottom.
- Notes and loosened messages sit above the first stay, one `Notice` for all of them.
- **States:** searching, results, loosened results, nothing found, place not covered, not a search, simple fallback, limit reached.
- Load 20 at a time.

## Editors (sheets)
| Part | Editor |
|---|---|
| Place | Search box over our places, popular areas, near a landmark |
| Dates | Calendar, plus "I'm flexible" with a month and number of nights |
| Guests | Stepper |
| Rooms | Steppers for bedrooms, beds, bathrooms |
| Type | Tick list |
| Price | Per night or whole stay, from and to |
| Amenities, vibes | Grouped tick lists. Say that vibes affect order only |
| Rules | Pets, celebration, smoking |

Each has a "Remove" action. The button says how many stays will show: "Show 3 stays". Fetch the count after a 300 ms pause, without calling Claude. An "Add" button after the sentence opens the parts not in use yet.

In the price editor, "per night" sets `nightly_max_kobo` and "whole stay" sets `total_max_kobo`. Only one is used at a time.

## Map
- Same filters and results as the list. Small sentence bar on top, price pins, results in a sheet with three heights: count only, half, full list.
- Tapping a pin selects it and shows that stay in the sheet. Swiping to another stay moves the selection.
- "Search this area" appears after moving the map. It sets `bounds` and clears the place, and the sentence then says "in this map area".
- Group pins that overlap. Say "Locations are approximate until you book."
- Give another way to do everything for people using a screen reader: the list has it all.

## Stay
In this order:
1. Photos edge to edge, with count, back, share and heart. Tapping opens them full screen.
2. Title, area, guests, bedrooms, beds, bathrooms.
3. **Matches your search:** only facts from the database that match the current filters. Hidden if there is no search.
4. Host first name and photo. "Ask {host} a question".
5. Description, cut at four lines with "Read more".
6. **What you'll have:** power first, then security, then features that were asked for, then the rest. Show four, then "Show all 9 features".
7. Where you'll be: approximate map.
8. Calendar, house rules, cancellation rules for the chosen dates, "Report this stay".

"Checked by the Homely team" shows only when a real check is on record (docs/12). It never shows on sample stays.

- Fixed booking bar: total for the chosen dates and "Book 25–27 Dec", or "₦135,000 a night" with a "Choose dates" button.
- **States:** dates taken, stay paused, sample stay (development only, clearly labelled).

## Check and pay
- Dates, guests, full price breakdown, refund dates for this booking worked out from today, link to the terms, one pay button.
- The hold starts on tapping pay, not before. Then the hold time is shown.
- The breakdown comes from `quote_booking()`.

## Payment status
Opens on return from Paystack. Checks the booking every 2 seconds for 1 minute, then says it's safe to leave. Ends in: confirmed, not paid yet (with "Try again" while the hold lasts), hold ended, or paid but being refunded.

## Trips and trip
- Upcoming, past, cancelled.
- Trip: dates, booking code, exact address with "Open in Maps", access instructions, check-in times, message host, price paid, cancel.
- Keep confirmed trips readable offline. People arrive with bad network.
- Cancel shows the exact refund first, then asks for confirmation.

## Messages and chat
- List: person, stay, last message, time, unread.
- Chat: stay details on top, messages, text box. Failed messages stay, with "Try again". Menu: report, block.
- Safety line at the top of a first chat: "Pay only through Homely. Never send money to a host directly."

## Sign in
A sheet over the current screen: Apple (iOS), Google, email code. Then ask for a first name if missing. Ask for a phone number only at first booking, and say why: "Your host uses this if you can't find the place."

## Account
Name, photo, phone, notifications, help, terms, privacy, sign out, delete account. "Hosting" appears only for hosts.

## Hosting
- Upcoming bookings with guest first name, dates and guests, and "Call Ada" until the stay ends or the guest blocks them. Calendar to block and unblock dates. Messages. Money due and paid, read only.
- Hosts can't edit stays. "Need a change? Contact us."
