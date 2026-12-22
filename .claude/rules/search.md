---
paths:
  - "supabase/functions/search/**"
  - "supabase/functions/_shared/search*"
  - "src/features/search/**"
  - "evals/**"
---
# Search
- Read `docs/03-search.md` before changing anything here.
- Claude returns filters only. The server builds the sentence and notes.
- A new filter means changing the contract, prompt, SQL, sentence, editor, fallback and evals together.
- Edits and paging never call Claude.
- After changing the prompt, model or contract, ask the owner to run `/search-evals`.
