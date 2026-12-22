# Homely

Homely is a mobile app for finding and booking short stays in Nigeria. Guests describe what they want in their own words, in English or Pidgin, and the app finds it.

This repository holds the app and the documents that describe how to build it. Check that the name "Homely" is free to use before launch (see `docs/12-launch.md`).

## Start here

1. **Install the tools**: [Node.js](https://nodejs.org) (LTS version), [Git](https://git-scm.com), [Docker Desktop](https://www.docker.com/products/docker-desktop/) (runs the test database) and [Claude Code](https://code.claude.com/docs). Put **Expo Go** on your phone.
2. **Get the code:** `git clone https://github.com/haybraham360/Homely.git`, then `npm install` inside the folder.
3. **Open Claude Code** in the folder with `claude`.
4. **Paste this first message:**
   > Read CLAUDE.md, BUILD_PLAN.md and docs/01 to docs/13. Don't write code yet. Tell me in plain language what you will build, anything in the docs that conflicts, and which accounts or keys you need from me for Phase 0.
5. **Build one phase at a time:**
   ```
   /build-phase 0
   ```
   When it finishes, try what it built, then run `/check-phase 0`. If the check passes, type `/clear` and start `/build-phase 1`.

Don't ask for the whole app in one go. Each phase ends with something you can test, so problems show up early.

## Accounts you will need

| Account | Needed from | What it is for |
|---|---|---|
| Supabase | Phase 1 | Database, sign-in, photos, server functions |
| Claude API (platform.claude.com) | Phase 3 | Understanding searches. Billed separately from a Claude subscription |
| Google Cloud | Phase 5 | Maps, and Google sign-in in Phase 6 |
| Expo | Phase 5 | Building installable versions of the app |
| Paystack | Phase 7 | Payments. Test mode is enough until launch |
| Apple Developer | Phase 6 | Sign in with Apple, and the App Store. Paid yearly |
| Google Play Console | Phase 12 | Play Store. One-time fee |

**Never paste a secret key into the Claude Code chat.** Put keys in the files that `.env.example` describes.

## What is in here

| File | What it holds |
|---|---|
| `CLAUDE.md` | Rules Claude Code reads every session |
| `BUILD_PLAN.md` | The 13 phases, with a finish line for each |
| `PROGRESS.md` | Where the build has reached. Claude Code keeps it up to date |
| `docs/01-product.md` | What we are building, for whom, and what is left out |
| `docs/02-architecture.md` | The parts of the system and how they connect |
| `docs/03-search.md` | How natural language search works |
| `docs/04-database.md` | The data, and who can see what |
| `docs/05-api.md` | Every server function |
| `docs/06-design.md` | Colours, type, components, wording |
| `docs/07-screens.md` | Every screen and its states |
| `docs/08-bookings-payments.md` | Holds, Paystack, cancellations, refunds |
| `docs/09-messaging.md` | Messages and notifications |
| `docs/10-security-privacy.md` | Security and personal data |
| `docs/11-testing.md` | What must be tested |
| `docs/12-launch.md` | What must be true before real money moves |
| `docs/13-decisions.md` | Choices made, why, and what you still need to decide |
| `docs/reference/` | Database SQL, search contract, search prompt |
| `docs/design/` | Pictures of the main screens, and the fonts |
| `data/` | Nigerian places, tags, holidays and 26 sample stays |
| `evals/` | 42 test searches with the right answers |
| `.claude/` | Agents, commands and rules for Claude Code |

## The most important thing to know

The 26 stays in `data/` are invented, for building and testing. **The app must never take real money for them.** The database hides them unless a development setting is on, and `docs/12-launch.md` blocks launch until real stays with real hosts are loaded.
