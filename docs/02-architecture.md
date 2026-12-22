# 2. Architecture

```
 Phone (Expo app)
   │  publishable key + the person's session
   ├───────────────► Supabase Auth, Storage, Realtime
   ├───────────────► Postgres, reads through row level security
   └───────────────► Edge Functions
                        ├─ search ──────────► Claude API (text to filters)
                        ├─ create-booking ──► Paystack (start payment)
                        ├─ paystack-webhook ◄─ Paystack (payment happened)
                        ├─ cancel-booking ──► Paystack (refund)
                        └─ jobs, notifications ► Expo push, email
```

## Who does what

| Part | Responsible for | Must not |
|---|---|---|
| App | Showing things, collecting input | Work out prices, decide availability, hold secrets |
| Postgres | Truth: availability, prices, booking states, access | Call outside services inside a transaction |
| Edge Functions | Talking to Claude and Paystack, privileged actions | Trust amounts or user ids sent by the app |
| Claude | Turning text into filters | See personal data, pick stays, write facts |

## Reading and writing

- **Simple reads** (a stay, my trips, my messages) go straight to Postgres with `supabase-js`. Row level security decides what comes back.
- **Simple writes** (save a stay, send a message, edit my profile) also go straight in.
- **Anything with money, a secret or an outside service** goes through an Edge Function.

## App structure

```
app/                       routes
  (tabs)/index  saved  trips  messages  account
  search  results  map  stay/[id]  checkout/[id]  trip/[id]  chat/[id]
  sign-in  hosting/…
src/features/{search,stays,bookings,messages,account,hosting}/
src/ui/   src/theme/   src/lib/
```

- **Server data:** TanStack Query. **Current search:** one small store holding `ResolvedFilters` and the sentence. List and map both read it.
- **Sign-in session:** follow Supabase's current guide for storing sessions in Expo. Don't invent a storage method.
- **Links:** `homely://stay/{id}`, `homely://trip/{id}`, `homely://chat/{id}`.

## Environments

| | Local | Production |
|---|---|---|
| Supabase | CLI and Docker | Its own hosted project |
| Sample stays | On | Off |
| Paystack | Test keys | Live keys, only after docs/12 |

Add a hosted staging project in Phase 5, when real phones need to reach the backend away from home. It uses test keys and sample stays, like local.

## Versions (checked 22 December 2026)

| Tool | Version | Note |
|---|---|---|
| Expo SDK | 58 (npm `latest` 58.1.4) | SDK 59 is in beta. Stay on 58 until 59 is stable and the app has tests |
| React Native | 0.88 | Comes with SDK 58 |
| `react-native-maps` | The version `npx expo install` picks | |
| `@supabase/supabase-js` | 2.x | |
| `@supabase/server` | 1.x | Handles key and session checks in Edge Functions |
| `@anthropic-ai/sdk` | 1.x | |

Supabase now uses publishable and secret keys in place of the old `anon` and `service_role` keys. API keys go in the `apikey` header. `Authorization` is only for a signed-in person's token. Many older tutorials get this wrong. See https://supabase.com/docs/guides/functions/auth
