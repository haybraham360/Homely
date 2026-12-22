---
paths:
  - "supabase/functions/**/{create-booking,paystack-webhook,payment-return,cancel-booking,jobs}/**"
  - "supabase/functions/_shared/**/*pay*"
  - "src/features/bookings/**"
---
# Money
- Read `docs/08-bookings-payments.md` before changing anything here.
- Integer kobo only. Name variables with `Kobo` or `_kobo`.
- `settlePayment(reference)` is the only path to a confirmed booking.
- Every step must be safe to run twice.
- After a timeout, look up what happened. Don't send again blindly.
- Test keys only, outside production.
