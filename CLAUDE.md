# Homely

Mobile app for finding and booking short stays in Nigeria using natural language search.

The product and design in `docs/` are approved. Treat them as the spec: don't restart brainstorming or redesign. If two docs conflict, or a doc is wrong about a library, stop and say so, then record the outcome in `docs/13-decisions.md`.

## Before you work

1. Read `PROGRESS.md`, then the current phase in `BUILD_PLAN.md`.
2. Read only the docs that phase lists.
3. Work on one phase at a time. Don't build ahead.

## Stack

- App: Expo SDK 58, React Native, Expo Router, TypeScript strict, TanStack Query, Zod
- Backend: Supabase (Postgres, Auth, Storage, Realtime, Edge Functions on Deno)
- Search parsing: Claude Haiku 5.5 (`claude-haiku-5-5`) through `@anthropic-ai/sdk`, server side only
- Payments: Paystack. Maps: `react-native-maps` with Google Maps

Your knowledge of these may be out of date. Check the current official docs before using an API for the first time in a phase, and install Expo packages with `npx expo install`.

## Layout

- `app/` routes only, thin. `src/features/<name>/` screens, hooks and API calls per feature
- `src/ui/` shared components. `src/theme/` tokens. `src/lib/` clients and helpers
- `supabase/migrations/`, `supabase/functions/`, `supabase/functions/_shared/`
- `scripts/` imports and evals. `data/` seed data. `evals/` search cases

## Commands (create these in Phase 0)

- `npm start`, `npm run typecheck`, `npm run lint`, `npm test`
- `npm run test:db` database tests, `npm run test:functions` Edge Function tests
- `npm run seed` load `data/` into the local database
- `npm run evals` run `evals/search-cases.jsonl` against the real model (costs money)
- `npm run check` typecheck, lint, unit, database and function tests

Run `npm run check` before saying anything is done, and show its real result.

## Rules that must never break

- **Claude never touches the database or writes facts about stays.** It turns text into filters. SQL finds the stays.
- **Money is integer kobo.** No floats. Prices, fees and totals are worked out in the database, never in the app.
- **A booking is confirmed only by `confirm_payment()`**, after reading the transaction back from Paystack's verify endpoint. The app returning from Paystack proves nothing.
- **Sample stays never appear or get booked in production.** `allow_sample_listings` stays false there.
- **Secrets stay in Edge Functions.** Only values starting `EXPO_PUBLIC_` may reach the app.
- **Every table has row level security.** A new table or function needs a test for who can't use it.
- **Exact address and host phone** are shown only to the host, operators and guests with a confirmed booking.
- Database changes go in a new migration. Never edit one that has been applied.
- Stay dates are plain `YYYY-MM-DD` strings in Africa/Lagos time. Never pass them through `new Date()` in the device's time zone.
- Never log message text, phone numbers, addresses, tokens or payment payloads.

## Working style

- Write the failing test first for database functions, money, dates, search resolution and Edge Functions.
- Keep changes small. Commit after each working step with a clear message.
- Don't add a library when a few lines will do. If one is needed, note why in `docs/13-decisions.md`.
- Every screen handles loading, empty, error and offline states.
- User-facing wording follows `docs/06-design.md`.
- Don't deploy, push migrations to a hosted project, or change live settings unless the user asks for that exact action.
- The owner is not a full-time developer. Explain results and any steps they must do in plain language.

## Review agents

Use `db-reviewer` after any migration, `payments-reviewer` after any change to bookings or money, `search-reviewer` after any change to the parser, `ui-reviewer` after a screen is finished, and `security-reviewer` before a phase is marked done.
