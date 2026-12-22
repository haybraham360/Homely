---
name: check-phase
description: Check honestly whether a phase is finished
argument-hint: "[phase number]"
disable-model-invocation: true
---
Check phase $ARGUMENTS of `BUILD_PLAN.md`. Don't trust `PROGRESS.md` or earlier claims. Don't fix anything during the check.

1. Run `npm run check` and keep the real output.
2. For each "Done when" line, find proof by running something. Label it: passed, failed, or needs the owner's phone.
3. Run the phase's reviewers, plus `security-reviewer`.
4. Look for skipped tests, leftover TODOs, fake data in real screens, and anything built from a later phase.

Reply with a table of the lines and results, then a plain verdict: ready for the next phase, or not yet and why. Offer to fix what failed.
