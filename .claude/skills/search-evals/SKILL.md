---
name: search-evals
description: Run the search test cases against the real model and explain the result
disable-model-invocation: true
---
1. Say about how much the run will cost, from the last measured cost per search.
2. Run `npm run evals`.
3. Compare each group with the pass marks in `docs/03-search.md`.
4. For each failure, show the text, what was expected and what came back. Decide whether the prompt, the resolver, the data or the test case is wrong.
5. Suggest the smallest general fix. Don't add a rule that fits only one case, and don't change an expected answer just to make it pass.
6. After a fix the owner agrees to, run it again and show before and after.
