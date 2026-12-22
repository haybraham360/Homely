# Progress

Claude Code updates this at the end of every working session. Keep it short.

**Current phase:** 2, not started

| Phase | Status | Date | Notes |
|---|---|---|---|
| 0 Foundation | Done | 22 Dec 2026 | Opens in Expo Go on the owner's phone. `npm run check` passes from a fresh clone in GitHub Actions. Security review: nothing serious, fixes applied |
| 1 Database and sample data | Done | 22 Dec 2026 | 3 migrations, local seed, 263 database tests incl. two real same-moment races. db-reviewer and security-reviewer findings fixed |
| 2 Design system and app shell | Not started | | |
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

- Keep Docker Desktop running while building. Disk space is tight (about 8 GB free).
- Phase 5: a free Supabase account (hosted staging), plus Google Maps keys and an Expo account.

## Known problems

- **Before any hosted database (Phase 5):** add the 30-messages-a-minute limit (docs/09) and a rate limit on `start_conversation`. The insert path exists already. Check the hosted project's "expose new tables" setting matches `supabase/config.jsonc`.
- Phase 8: `complete_stays()` marks stays completed at midnight Lagos time on check-out day, so the guest loses the address before the 11:00 check-out. Move it to after check-out time.
- Phase 9: chats that already exist about sample stays keep working when samples are off (`can_message` doesn't check). Push tokens are keyed by token alone, so a shared phone can't move its token to a second account.
- Database tests: run `npm run db:start` and `npm run seed` first. Use `supabase db diff --schema public` only after `npm run db:reset`.
- The first screen uses plain React Native text and fixed sizes. Phase 2 replaces it with the design system.
- App icon and splash image are still the Expo starter pictures.
- `npm audit` lists denial-of-service issues in build tools that Expo depends on. Not used at runtime. Recheck in Phase 11. Do not run `npm audit fix --force`, which would move Expo off SDK 58.
