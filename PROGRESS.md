# Progress

Claude Code updates this at the end of every working session. Keep it short.

**Current phase:** 0, in progress

| Phase | Status | Date | Notes |
|---|---|---|---|
| 0 Foundation | In progress | 22 Dec 2026 | App, lint, tests, Supabase CLI, Deno, commands, env check and CI set up. Database tests wait for Docker. Phone test not done yet |
| 1 Database and sample data | Not started | | |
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

- Install and open Docker Desktop (needs about 5 GB free disk). Then `npm run check` can run the database tests.
- Open the app in Expo Go on your phone and confirm it shows "Homely".

## Known problems

- `npm run check` stops at `test:db` until Docker is running.
- The first screen uses plain React Native text and fixed sizes. Phase 2 replaces it with the design system.
- App icon and splash image are still the Expo starter pictures.
