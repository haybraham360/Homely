---
description: Run the search evals against the real model (costs about 2 US cents)
---

Run the search evals: `npm run evals`.

This calls Claude Haiku 5.5 once per case in `evals/search-cases.jsonl` and costs money, so first tell the owner the rough cost and ask before running it. It needs `ANTHROPIC_API_KEY` in `supabase/functions/.env`; never ask for the key in chat.

Afterwards, show the pass marks table and every wrong answer, explain in plain language what failed and why, and record the run (date, pass marks, cost per 1,000 searches) in `PROGRESS.md`.
