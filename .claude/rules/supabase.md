---
paths:
  - "supabase/**/*"
  - "scripts/**/*"
---
# Database and server functions
- New table: row level security, revoke, grants, policies, tests for people who must be refused.
- New function: revoke execute from everyone, then grant to who needs it. Use `security definer` only when needed, always with `set search_path = ''`.
- Send Supabase API keys in `apikey`. `Authorization` is only for a person's token.
- Check input with Zod at the edge of every function. Take the user id from the session.
- Set a timeout on every outside call. Never make one inside a database transaction.
- Scripts that write data print which project they target, and refuse production unless given an explicit flag.
