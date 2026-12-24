# 8. Bookings and payments

## Booking states

```
             pay on time
  held ─────────────────────► confirmed ──── check-out ───► completed
   │ 15 minutes pass              │
   ▼                              ▼ cancel
 expired ── late payment, dates   cancelled ──► refund by the rules
             still free ► confirmed
          └─ dates taken, or check-in day passed ► full refund
```

`held` and `confirmed` block the dates. All changes happen inside the SQL functions.

## Price

```
nights × nightly price
+ cleaning fee
+ service fee      10% of the two above (app_settings.service_fee_bps)
+ tax              only from active tax_rules, all off at first
= total
```

Host is due: nights × nightly price + cleaning fee. The 10% is a starting guess for the owner to set.

## Paying

1. The app shows `quote_booking()`, and the guest taps pay.
2. `create-booking` holds the dates and calls `POST https://api.paystack.co/transaction/initialize` with `email`, `amount` (kobo, as a string), `currency: "NGN"`, `reference`, `callback_url` (our `payment-return` page) and `metadata` with the booking id only.
3. The app opens `authorization_url` with `expo-web-browser`. We never see card details.
4. Paystack sends `charge.success` to our webhook, **and** the reconcile job catches anything missed.
5. Either way, run the same `settlePayment(reference)`:
   - Call `GET /transaction/verify/{reference}`.
   - Only if its status is `success`, call `confirm_payment()` with the amount and currency **from that answer**.
   - Act on the result:

| Result | Action |
|---|---|
| `confirmed` | Notify guest and host |
| `already_confirmed` | Nothing |
| `needs_refund` | Send the refund, tell the guest |
| `amount_mismatch` | Alert an operator, change nothing |
| `unknown_reference` | Log it, alert an operator |

Tapping pay again during the hold makes a new payment for the same booking. If both succeed, the second is refunded automatically.

## Webhook

Paystack has two signature styles. Check which one the account sends:

- **Current:** header `Paystack-Signature: t=<seconds>,v1=<key id>:<hex>`. HMAC SHA-512 over `t`, a dot and the raw body, using the webhook signing secret (`whsec_…`). Reject if `t` is more than 300 seconds off.
- **Older:** header `x-paystack-signature`. HMAC SHA-512 of the raw body, using the secret key.

Support the current one. Add the older one only if the account needs it. Then:

1. Read the raw body **before** parsing it. Compare signatures in constant time.
2. Save the event by the SHA-256 of its body. If it exists and has `processed_at`, return 200.
3. Handle it, set `processed_at`, return 200. On failure return 500, and Paystack will retry.

Handle `charge.success`, `refund.processed`, `refund.failed` and `refund.needs-attention`. Accept and ignore the rest. Events can arrive twice, late or out of order.

## Cancelling

| Who and when | Refund |
|---|---|
| Guest, 5 or more days before check-in | All of it |
| Guest, 2 to 4 days before | Half of the total |
| Guest, 1 day before | None |
| Guest, on or after check-in day | Can't cancel in the app, contact support |
| Host or operator, any time | All of it |

Days are counted in Lagos time. Hosts ask an operator to cancel, and there is no host cancel button in version one.

When a guest cancels late and gets less than a full refund, `cancel_booking()` marks the host payout as withheld. An operator then decides the host's share. This is an open decision in docs/13.

## Refunds

1. The SQL function adds a `requested` row.
2. The `send-refunds` job claims it by setting `processing` in the database, then calls `POST https://api.paystack.co/refund` with `transaction` (our payment reference), `amount` in kobo, and our refund id in `merchant_note`. Paystack takes no refund reference of ours (docs/13).
3. If the answer is lost, **don't send it again blindly**. Read the list with `GET /refund?from=…` first and look for our note. Send again only when the full list shows no refund of that payment.
4. The webhook sets `processed`, `failed` or `needs_attention`. The last two alert an operator. "Needs attention" means Paystack wants the guest's bank details, which an operator handles in the Paystack dashboard, never in our app.

Tell guests that the money can take up to 10 business days after Paystack processes it.

## Paying hosts

By hand in version one. An operator pays from the Paystack dashboard after check-in, then marks the `payouts` row paid. Document the steps in `docs/runbook.md`.

## Sources

- https://paystack.com/docs/payments/webhooks/
- https://paystack.com/docs/api/transaction/
- https://paystack.com/docs/payments/refunds/
