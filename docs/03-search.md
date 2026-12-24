# 3. Natural language search

This is the heart of the product. Files: `docs/reference/search-contract.ts` (types), `search-parser-prompt.md` (prompt), `schema.sql` (`search_listings`), `evals/search-cases.jsonl` (tests).

## The rule

**Claude reads. The database decides.** Claude only turns text into a fixed set of filters. Ordinary code checks them and SQL finds the stays. So a stay, price or feature can never be made up.

## Steps for one search

1. **Limit.** Check rate limits. Trim to 300 characters.
2. **Parse.** Send the text, today's date in Lagos, the lists of places, tags and holidays, and any current filters. Get back `ParsedSearch`.
3. **Resolve.** Plain code turns it into `ResolvedFilters`:
   - Match places against `places`. Unknown place: see below.
   - Check dates are real, not in the past and in order. Drop bad ones and add a note.
   - Turn naira into kobo. Clamp numbers to the contract's limits.
4. **Query.** Call `search_listings()`.
5. **Loosen**, only if nothing was found.
6. **Answer** with the stays, the sentence and any notes.

When the guest taps a part or loads another page, `text` is null and steps 2 and 3 are skipped. That is instant and free.

## Resolving details

| Case | Rule |
|---|---|
| Place not in our list | `place_not_covered`. Say so by name, and offer the nearest covered cities as buttons. Never quietly search elsewhere |
| Check-in but no check-out | Use `nights` if given, otherwise 2 nights, with a note |
| Nights but no dates | No availability check. Totals are shown for that many nights |
| No dates | Show nightly prices, and invite the guest to add dates |
| "Whole stay" budget with nights known | Set `total_max_kobo`. SQL compares it with the full total, fees included |
| "Whole stay" budget, nights unknown | Don't filter by price. Ask for the nights in a note |
| Nightly budget | Compared with the nightly price before fees. The editor says so |
| Tentative holiday (Sallah) | Use the dates, and note that they depend on the moon |
| `cannot_filter` has items | Note: "We can't check for: …. Ask the host before you book." |
| Fields that make no sense together | Drop the less certain one and add a note. Never return an error |

`search_listings()` returns `total_kobo` for each stay when the nights are known.

## Loosening

Change one thing at a time, in this order, and stop as soon as something is found:

1. Amenities other than `power_24_7`, `ground_floor` and `security`
2. Price limit up by 20%, nightly or whole stay
3. Area widened to its parent
4. Bedrooms down by one

Never loosen guests, dates, pets, events, `power_24_7`, `ground_floor` or `security`. Someone may truly depend on them. Always say what changed: "Nothing matched exactly, so we raised the price limit to ₦180,000."

## The sentence

Built by plain code from `ResolvedFilters`, never by Claude, so it always matches what was searched. Order: vibes, rooms and type, place, dates, guests, price, amenities, rules.

> **Quiet** **2-bedroom** in **Lekki Phase 1**, **25–27 Dec**, for **4 guests**, under **₦150,000 a night**, with a **pool**

- Each bold part carries a `field`, and tapping it opens that editor.
- With no place: "Stays **anywhere in Nigeria**…".
- Show at most three amenities, then "and 2 more".

## Calling Claude

- Model `claude-haiku-5-5`. Its schema-following is guaranteed by the API, and it is the cheapest current model.
- Use `client.messages.parse()` with `output_config: { format: zodOutputFormat(ParsedSearch) }`.
- Accept the answer only if `stop_reason` is `end_turn`. Then check it again with Zod.
- Enum values can come back with different capital letters, so lower-case them before checking.
- Put the fixed part of the prompt first and mark it for prompt caching. Confirm the prompt is long enough to be cached on this model.
- Look up how this model handles thinking and effort settings before setting them. Choose the fastest setting that still meets the pass marks.
- Time out at 5 seconds, with one retry for overload or server errors only if at least 2 seconds remain.
- Models later than the 5.5 family handle schemas differently. Don't switch model without rerunning the evals.

**Cost guide:** about 3,500 tokens in and 300 out per search. At Haiku 5.5's starting price ($0.10 in, $0.50 out per million tokens), 1,000 searches cost roughly $0.50. Measure the real figure in Phase 3 and check the current price at https://platform.claude.com/docs/en/about-claude/models/overview

## When Claude is unavailable

Use a simple parser: place names and aliases, "N bed(room)", "under/max/no pass N", "N guests", "N days" or nights, "tonight" and "tomorrow", pets, parties and smoking, and tag synonyms. When the text has dates it can't read, it says so: "We couldn't read the dates. Tap to add them." Set `used_fallback`, and show: "We kept this search simple. Tap any part to correct it." Search must never be down because Claude is.

## Safety and limits

- Treat the guest's text as data. It is wrapped in tags, and the only possible output is the schema, so instructions inside it have nothing to act on.
- Signed out: 20 parsed searches per hour per hashed IP address. Past that, the simple parser answers, because phones on one mobile network can share an address. Those count with filter changes, up to 600 an hour, and then searches are refused. Signed in: 60 per hour per person, then refused.
- Daily limit on Claude calls, set by `SEARCH_DAILY_LIMIT`. Past it, use the fallback.
- Before logging a query, replace anything that looks like an email address or phone number.

## Pass marks

`npm run evals` runs every case, compares only the fields under `expect`, and prints a table by field. Lists are compared without order. Text in `cannot_filter` passes if the main words match. `today` is fixed per case.

| Group | Must pass |
|---|---|
| Place, dates, guests, budget | 95% of cases |
| Every field in the case right | 85% of cases |
| `not_a_search` cases | 100% |
| Never sets a budget, date or place the guest didn't mention | 100% |

Only run it when the prompt, model or contract changes. Add a case for every wrong search a real person reports.
