---
paths:
  - "app/**/*.{ts,tsx}"
  - "src/**/*.{ts,tsx}"
---
# App code
- Route files stay thin. Screens and hooks live in `src/features/`.
- Use tokens from `src/theme`. No raw colours or font sizes in screens.
- Use our `Text` component, never React Native's directly.
- Server data goes through TanStack Query, with keys defined in one file per feature.
- Format money only with `formatNaira(kobo)`, and dates only with the helpers in `src/lib/dates.ts`.
- Pressable things need an accessibility role and label.
- Map server error codes to wording in one place. Never show a raw error.
