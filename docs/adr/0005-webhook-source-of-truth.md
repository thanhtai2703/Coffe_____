# ADR 0005 — The payment webhook is the source of truth

- Date: 2026-07-26
- Status: accepted

## Context

After the customer confirms a card payment, the client may close the tab, lose
network, or have its redirect blocked. If we mark an order `paid` because the
client told us it succeeded, we will both miss real payments and be spoofable.
The provider (Stripe-style) delivers webhooks that are authoritative, but they
can be duplicated, arrive out of order, and be forged.

## Decision

An order moves to `paid` **only** through the webhook handler, never through a
client callback. `POST /v1/webhooks/stripe` solves five problems:

1. **Signature.** Verify an HMAC over the *raw* request body
   (`rawBody: true` in Nest). A JSON-reparsed body would not match. On failure
   we log the attempt and return `200` without revealing why.
2. **Idempotency.** `payment_events` has `UNIQUE (provider, provider_event_id)`.
   The first insert wins; a duplicate delivery inserts nothing and short-circuits.
   So three deliveries of one event produce one `paid` event and one queued email.
3. **Locking.** Processing happens in a transaction that does
   `SELECT ... FOR UPDATE` on the order row, so concurrent deliveries serialize.
4. **Side effects after commit.** Emails/jobs are enqueued only after the
   transaction commits, and are themselves idempotent via `sent_emails
   (order_id, type)`.
5. **Out-of-order delivery.** The provider does not guarantee order. Every
   handler is idempotent and order-independent: `onPaid` returns early if the
   order is already paid; if a `payment_intent.succeeded` arrives for an order
   that already `cancelled`/`expired` (the payment-at-second-899,
   hold-expired-at-900, webhook-at-901 race), it enqueues an automatic refund
   instead of silently dropping the customer's money.

A dev-only `POST /v1/payments/simulate` builds a correctly signed event and
feeds it through the exact same handler, so the demo never bypasses the
paid-status transition.

## Consequences

- Payment status is trustworthy and replayable (`payment_events` stores raw
  payloads).
- The webhook must return `500` on a genuine processing error so the provider
  retries; only signature failures return `200`.
- Swapping the simulated provider for the real Stripe SDK touches
  `payment-provider.ts` only — the handler, idempotency, and ordering logic are
  unchanged.
