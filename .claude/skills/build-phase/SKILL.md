---
name: build-phase
description: Build one phase from BUILD_PLAN.md
argument-hint: "[phase number]"
disable-model-invocation: true
---
Build phase $ARGUMENTS from `BUILD_PLAN.md`. If no number was given, use the current phase in `PROGRESS.md`.

1. Read `PROGRESS.md`. If an earlier phase isn't done, stop and say which one.
2. Read the phase and the docs it lists. Open the code it will touch.
3. Check the current official docs for any library used for the first time.
4. If the owner must provide something, ask now, in plain language, with exact steps. Continue with whatever doesn't need it. Never ask for a secret in chat. Say which file it goes in.
5. Make a short task list. Mention anything in the docs that looks wrong before building on it.
6. Build in small steps, test first, committing each working step. Stay inside this phase.
7. Run `npm run check`, then the phase's reviewers. Fix every real problem and run them again.
8. Go through "Done when" line by line and show the evidence for each. If one needs the owner's phone, mark it as waiting for them.
9. Update `PROGRESS.md`, and `docs/13-decisions.md` if anything changed.
10. Finish with: what works now, what to try on the phone step by step, and what is still open.

Never mark a phase done with a failing or skipped test.
