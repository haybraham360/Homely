# 13. Decisions

Add new ones at the top of the list, with a date and a reason. Don't delete old ones, mark them replaced.

## Decided by the owner (22 December 2026)

- This is a real product to launch.
- Version one has booking and payment, map, messages, accounts and saved stays.
- Stays are in Nigeria.
- The interface should be similar to Airbnb, but better. See docs/06, "The idea", for what is kept and what is improved. This replaced an earlier design whose home screen was only a request box.
- Stays are loaded in by our team, starting with samples.

## Decided while writing these docs

The owner can change any of these. Cheapest to change before the phase shown.

| Choice | Why | Instead of | Before phase |
|---|---|---|---|
| Real stays replace samples before launch | Taking money for invented stays would be fraud | Launching with samples | 12 |
| Hosts can reply, see bookings and block dates, but not create stays | Messages and bookings need a real person on the other side | Full host tools | 10 |
| Expo | One codebase for iPhone and Android | Swift and Kotlin, Flutter | 0 |
| Supabase | Database, sign-in, live chat and functions in one | Firebase, own server | 0 |
| Claude fills in filters, SQL finds stays | Nothing can be made up, and it is easy to test | A chatbot that recommends stays | 3 |
| Fixed tags and text matching, no vector search | Clear reasons for each match. Enough for hundreds of stays | Embeddings | 3 |
| Claude Haiku 5.5 | Cheapest current model, and guarantees the answer format | Sonnet 5.6 | 3 |
| Plain latitude and longitude | Enough for "near X" at this size | PostGIS | 1 |
| Paystack | Built for naira cards, transfers and USSD | Flutterwave, Stripe | 7 |
| Instant booking | Simpler, and the guest knows at once | Host approves each request | 7 |
| Hosts paid by hand | Few hosts at first, and mistakes are easier to catch | Automatic split payments | 10 |
| Email code, not SMS code | Cheaper and more dependable to start | Phone sign-in | 6 |

## Still for the owner to decide

| Question | Assumed for now | Needed by phase |
|---|---|---|
| Service fee | 10%, paid by the guest | 7 |
| Cancellation rules | As in docs/08 | 7 |
| Host's share when a guest cancels late | An operator decides each time | 8 |
| Caution fees | Not supported. Hosts may not ask for them outside the app | 10 |
| First city | Lagos | 12 |
| Support channel | WhatsApp line | 12 |

## Changes during the build

- **23 December 2026 (Phase 3): one copy of the search contract, dates and money.** They live in `supabase/functions/_shared/`; `src/lib/search-contract.ts`, `dates.ts` and `money.ts` re-export them, so the app and the server can't drift apart.
- **23 December 2026 (Phase 3): the search function has its own `deno.json`**, as Supabase recommends, with exact versions. The Claude SDK is 1.24.0, not the newest 1.25.0, because Deno refuses packages less than a day old (a supply-chain safety rule worth keeping). `npm run test:functions` uses this file; later functions get their own.
- **23 December 2026 (Phase 3): Claude reads with thinking off and effort low**, the fastest setting on Haiku 5.5. Raise them only if the evals miss a pass mark. The answer's schema comes from Zod; our own reader lower-cases enum values before checking.
- **23 December 2026 (Phase 3): loosening steps build on each other.** "One thing at a time" is read as: drop the optional amenities; if still nothing, also raise the price; and so on. `loosened` lists every change made, such as "Left out a swimming pool" and "Raised the price limit to ₦144,000".
- **23 December 2026 (Phase 3): search errors.** A missing or wrong publishable key is `invalid_request` (401). A database or server failure is the new code `search_unavailable` (500); docs/05 listed only `rate_limited` and `invalid_request`. Tapped edits and paging have their own limit of 600 an hour per person or address, as they never reach Claude.
- **23 December 2026 (Phase 3): missing settings fail safe.** Without `SEARCH_DAILY_LIMIT`, Claude is never called (simple parser only). Without `IP_HASH_SALT`, signed-out searches fail rather than store addresses weakly hashed.
- **23 December 2026 (Phase 3): the simple parser skips "the capital" and "landmark"** as place names. They are listed other names for Abuja and Landmark Beach, but are ordinary words ("what is the capital of France"). The simple parser also can't tell an unknown town from any other word, so "Owerri" without Claude searches everywhere, and the sentence says "anywhere in Nigeria".
- **23 December 2026 (Phase 3): the sentence has its own words for tags**, in `sentence.ts`: "high-end" for luxury, "beachside" for near the beach, "a swimming pool". The tag labels in the database stay as they are, for the stay page.
- **23 December 2026 (Phase 3 security review): limits added to the search contract.** `docs/reference/search-contract.ts` and its copy in `_shared` now cap the place, type, amenity and vibe lists in `ResolvedFilters` at 20 and `offset` at 1,000, and the request body at 16 KB. `ParsedSearch` is unchanged. The reference file was edited on purpose, so the two copies still match.
- **23 December 2026 (Phase 3 security review): the daily Claude cap resets at midnight UTC** (01:00 in Lagos), because `hit_rate_limit` windows line up with UTC. Signed-out searches may use at most half of it, so one busy address range can't use up everyone's Claude searches. The caller's address is read from the right of `x-forwarded-for`, skipping `TRUSTED_PROXY_HOPS` proxies (1 by default); check this number on the hosted project before launch.
- **23 December 2026 (Phase 3 security review): old search logs and rate-limit rows are deleted by the Phase 8 clean-up job** (docs/05). Until then they only build up on the local database.
- **23 December 2026 (Phase 3 search review): fixes after the search review.** Claude gets the text with phone numbers and emails already blanked. Paging ignores any text, and blank text counts as no text. Numbers lowered to a limit (30 guests, 90 nights, 15 bedrooms) say so in a note. A place or landmark we don't know, with nothing we do know, is `place_not_covered`, and the rest of the search is kept so the guest can pick a city and carry on. An unknown place to leave out gets a note. Filters sent back by the phone lose a total budget that has no nights, and a minimum above the maximum. A raised whole-stay limit reads "Raised the total price limit to …". The simple parser now respects "not", "no", "without" and "except" (but not "no pass"), reads "next tomorrow" and "day after tomorrow", adds adults and children but not infants, never reads a count ("max 4 guests") as money, and skips the tag words "budget" and "outside". Eleven eval cases were added (s43 to s53) for these.
- **23 December 2026 (Phase 3 search re-review): second round of fixes.** The simple parser counts "not", "no", "without" or "except" only straight before a place or tag, with only small words between ("not on the island", "no be lekki"), so "no wahala, lekki" keeps Lekki. "within 500m of the beach" is a distance, not a budget. Blanking phone numbers leaves written dates and date ranges alone ("24.12.2026 - 27.12.2026"), so Claude still sees them. An unknown landmark with no known place says "We couldn't find … on our map. Try an area or city." rather than that we don't cover it. `place_not_covered` keeps its other notes after its own. The 30-guest note adds "Ask the host if everyone can stay." With both price limits, the loosening note names both. Eval cases s54 to s57 cover these. Not changed: "2 kids" alone counts 2 guests (a broader search, not a wrong one), and a landmark asked to be left out is dropped without a note.
- **23 December 2026 (Phase 4): three small libraries.** `@tanstack/react-query` (already named in the stack) for all server data. `@react-native-async-storage/async-storage`, because Supabase's current Expo guide stores the sign-in session there (docs/02 says to follow that guide), and recent searches, the chosen city and the last home rows use the same store. `expo-network` tells TanStack Query when the phone is offline, as TanStack's React Native guide shows.
- **23 December 2026 (Phase 4): Explore, Search and Results share the Explore tab** (`app/(tabs)/(explore)/`), so the tab bar stays under results, as in the design picture.
- **23 December 2026 (Phase 4): home rows are fixed filters.** "Room for the whole family" is 3+ bedrooms, family-friendly first. "Good for work trips" requires Wi-Fi, work-ready first. "Close to the water" can't use vibes, which only change the order (docs/03), and the contract has no water filter, so it is stays near a waterside landmark (Landmark area, Victoria Island, for Lagos). Cities with no such landmark in our places have no water row. Rows and edits go through the search function with no text, so they share its rate limit and never reach Claude.
- **23 December 2026 (Phase 4 security review): typed text never travels in a link.** The Search screen hands its text to Results in memory. A link such as `homely://results?text=…` only fills the search box, so nobody can make a person's phone start a search (and a Claude call) without them pressing Search. Links with filters still run, as they never reach Claude.
- **23 December 2026 (Phase 4 UI review): fixes.** Offline now shows the offline message instead of loading forever (TanStack pauses requests while offline). The Place, Dates and Amenities sheets scroll. A failed change keeps the last sentence to tap. Explore says what actually went wrong, and a slow answer says "not working right now" rather than "offline". A saved home row is shown only for the same dates and city. Follow-ups are not saved as recent searches. Screen readers hear "Searching" and then the result. Results cards are drawn once each. "Nothing found" keeps its notes and offers "Change search". A pencil button next to the sentence opens the follow-up box, for people who can't tap the space around the words. The Place sheet shows cities, popular areas and landmarks.
- **23 December 2026 (Phase 4): not built yet, on purpose.** The Map button and map (Phase 5), hearts and saving (Phase 6), and the stay page (Phase 5; tapping a stay opens a placeholder). Stays show the plain placeholder photo until hosts can upload photos (Phase 10).
- **23 December 2026 (Phase 4): while a new search loads, the last results stay on screen behind placeholders**, and the sentence shows the guest's own words for a typed search, or the last sentence for an edit.
- **23 December 2026 (owner): the paid eval run is on hold, and Phase 4 starts without it.** The owner has no budget for the Claude API now. Search runs on the simple parser (no `ANTHROPIC_API_KEY`, no `SEARCH_DAILY_LIMIT`), which the Phase 3 tests and the live local run already cover. Phase 3 stays open on one item, "`npm run evals` meets the pass marks", to be done when a key with a spending limit is added. Until then, search quality on free-form or Pidgin text is limited to what the simple parser reads.
- **23 December 2026 (owner): "this weekend" on a Saturday follows docs/03** and means the next Friday to Sunday, not tonight to Sunday. The owner chose to keep the spec rule.
- **23 December 2026 (Phase 3): the app shows the simple-search wording itself** ("We kept this search simple…") when `used_fallback` is true; it is not repeated in `notes`. For `place_not_covered`, the app offers covered cities from the `places` table, as the contract has no field for them.

- **22 December 2026 (Phase 2): Feather icons come from `@react-native-vector-icons/feather`.** The owner chose Feather. Expo's docs now say `@expo/vector-icons` will be deprecated and point to these per-set packages, so the same icons come from the newer package. It works in Expo Go and loads its font itself. Feather has no filled heart, so a saved stay's heart fills its white circle with indigo instead.
- **22 December 2026 (Phase 2): editor sheets use Expo UI's `BottomSheet`; the map's results sheet is built by hand.** The owner chose Expo UI's sheet, which uses each phone's own sheet. That sheet always covers the screen with a dimmed layer, and the results sheet must leave the map usable behind it, so `ResultsSheet` is built with Reanimated and Gesture Handler (both already installed). On Android, Expo UI's sheet rests only at half or full height.
- **22 December 2026 (Phase 2): map pins over ₦1 million show `₦1.1m`.** docs/06 gives only the `₦135k` form. Under ₦1,000 the pin shows the full amount.
- **22 December 2026 (Phase 2): amounts with kobo show them**, such as `₦28,500.50`, because service fees and tax are rounded to the kobo in the database. Whole naira show no decimals.
- **22 December 2026 (Phase 2): unit tests run with the clock in a far-off time zone** (Pacific/Kiritimati, UTC+14), so any code that uses the phone's time zone for stay dates fails in tests.
- **22 December 2026 (Phase 2 security review): `plist` 3.1.1 is accepted for now.** It has a known high-severity bug, but it runs only on the developer's computer while building, never in the app, and Expo's own build tools use the same version. Forcing version 5 could break iOS builds. Look again when Expo updates it, and before release (docs/10 checklist).
- **22 December 2026 (Phase 2): the component gallery is development only.** `npm run check:release` builds release bundles and fails if gallery text is in them. Run it before every release. The `if (__DEV__)` branch in `app/gallery.tsx` lets the bundler drop it from release builds. A production export was checked and has none of its text. Keep that shape if the file changes.

- **22 December 2026 (owner): public names show only hosts, yourself, and people you are talking to.** Before, `public_profiles` listed every account's first name and photo to anyone. Recommended by both Phase 1 reviewers. Migration `20261222140000`.
- **22 December 2026 (Phase 1 reviews): database fixes in migration `20261222140000`.** A missing payment amount or currency never confirms. `confirm_payment` locks the stay first, so a host blocking dates and a late payment can't both win. A cancel with no person attached is refused, and a missing refundable payment is the named error `payment_not_found`. Hosts see bookings only once paid. `search_listings` refuses windows over 366 days, stays over 90 nights and past check-ins (`invalid_search`). `is_available` says nothing about stays the caller can't see. Reports only about stays you can see or chats you are in. New tables, sequences and functions start with no rights for app users.
- **22 December 2026 (Phase 1): database add-ons live in the `extensions` schema**, not `public`, as Supabase expects. `btree_gist` still powers the no-double-booking rule, and the booking code default calls `extensions.gen_random_bytes`. The first migration is otherwise identical to `docs/reference/schema.sql`.
- **22 December 2026 (Phase 1): `create_booking()` checks the dates first.** The tests found that check-out before check-in gave a raw Postgres error. Fixed in migration `20261222130000`. `block_dates()` and `is_available()` have the same weakness, noted in PROGRESS.md for Phase 4 and 10, where the app first calls them.
- **22 December 2026 (Phase 1): the database tests need a seeded local database.** `npm run test:db` expects `npm run db:start` and `npm run seed` first, locally and in GitHub Actions. The test-only `tests` schema of helpers is created by the tests themselves and never by a migration.
- **22 December 2026 (Phase 1): the "same moment" booking test uses `dblink`** to open two real database connections, only inside the test. Nothing in the app or migrations uses it.
- **22 December 2026 (Phase 1): `npm run seed` writes only to the local database.** Loading places, tags and holidays into staging and production gets its own guarded path when those projects exist (Phase 5 and 12).
- **22 December 2026: safer local Supabase settings** (Phase 0 security review). New tables are not exposed to the API until a migration grants access (`auto_expose_new_tables: false`), so a forgotten grant fails closed. Email codes last 10 minutes and can be resent once a minute, email sign-ups must be confirmed, passwords need 8 characters, and S3 access to storage is off. Before linking a hosted project, also set `site_url` and the redirect URLs to the real `homely://` values.
- **22 December 2026: the app accepts a plain `http` Supabase address only for local and home-network hosts.** A hosted database must use https.
- **22 December 2026: the app is called Homely.** Decided by the owner. Replaces the working name "Duro", so the link scheme is `homely://` and payment references start `homely_`. The name still has to be cleared for business, domain and store use before launch (docs/12).
- **22 December 2026: built inside the existing `homely` Expo SDK 58 project** instead of a fresh scaffold in a temporary folder. Same SDK, so the outcome is the same. The starter demo screens are removed in Phase 0.
