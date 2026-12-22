# Progress

Claude Code updates this at the end of every working session. Keep it short.

**Current phase:** 2, built, waiting for the owner's phone checks

| Phase | Status | Date | Notes |
|---|---|---|---|
| 0 Foundation | Done | 22 Dec 2026 | Opens in Expo Go on the owner's phone. `npm run check` passes from a fresh clone in GitHub Actions. Security review: nothing serious, fixes applied |
| 1 Database and sample data | Done | 22 Dec 2026 | 3 migrations, local seed, 263 database tests incl. two real same-moment races. db-reviewer and security-reviewer findings fixed |
| 2 Design system and app shell | Waiting for phone checks | 22 Dec 2026 | Tokens, fonts, 25 components, five tabs, development gallery. 106 unit tests incl. font character check. ui-reviewer and security-reviewer findings fixed. `npm run check:release` keeps the gallery out of release builds |
| 3 Search brain | Not started | | |
| 4 Search screens | Not started | | |
| 5 Stay page and map | Not started | | |
| 6 Accounts and saved stays | Not started | | |
| 7 Booking and payment | Not started | | |
| 8 Trips, cancellations and jobs | Not started | | |
| 9 Messages and notifications | Not started | | |
| 10 Hosting and stay import | Not started | | |
| 11 Hardening | Not started | | |
| 12 Launch | Not started | | |

## Waiting on the owner

- **Phase 2 phone checks** (Account tab, then Component gallery, on an Android phone and an iPhone):
  1. ₦ and "Ṣadé, Ọlá, Ẹ̀gbá" look right in every style, with no clipped tone marks.
  2. With the largest text size, every button, sheet, tab label and the booking bar still fits.
  3. With VoiceOver or TalkBack, each yellow part is one button, photo swipes say "Photo 1 of 3", the results sheet changes height, and calendar days say check-in and check-out.
  4. The price editor: the field stays above the keyboard and "Show 3 stays" can be reached.
  5. With reduced motion on, the marker and the results sheet change at once.

- Keep Docker Desktop running while building. Disk space is tight (about 8 GB free).
- Phase 5: a free Supabase account (hosted staging), plus Google Maps keys and an Expo account.

## Known problems

- **Before any hosted database (Phase 5):** add the 30-messages-a-minute limit (docs/09) and a rate limit on `start_conversation`. The insert path exists already. Check the hosted project's "expose new tables" setting matches `supabase/config.jsonc`.
- Phase 8: `complete_stays()` marks stays completed at midnight Lagos time on check-out day, so the guest loses the address before the 11:00 check-out. Move it to after check-out time.
- Phase 9: chats that already exist about sample stays keep working when samples are off (`can_message` doesn't check). Push tokens are keyed by token alone, so a shared phone can't move its token to a second account.
- Database tests: run `npm run db:start` and `npm run seed` first. Use `supabase db diff --schema public` only after `npm run db:reset`.
- Phase 4: set `sample` on `StayCardData` in the one function that turns a listing into a card, with a test, so a sample stay always shows its label. Short sentence parts such as "pool" are under 48 wide, so "Change search" is always shown.
- Phase 5: price pins draw only. Taps and the screen reader label go on the map Marker. Check that the iOS sheet doesn't double the bottom space below the home bar.
- Offline and error states on the tabs come with real data, from Phase 4 on.
- App icon and splash image are still the Expo starter pictures.
- `npm audit` lists denial-of-service issues in build tools that Expo depends on. Not used at runtime. Recheck in Phase 11. Do not run `npm audit fix --force`, which would move Expo off SDK 58.
