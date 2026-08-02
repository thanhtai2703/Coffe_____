# ADR 0003 — Reservation with TTL instead of decrementing stock directly

- Date: 2026-07-26
- Status: accepted

## Context

At checkout a customer intends to buy but has not paid yet. If we decrement
stock the moment an order is created, abandoned checkouts hold inventory
forever. If we only decrement on successful payment, two customers can both pass
the availability check during the payment window and oversell the last unit.

## Options Considered

1. Decrement stock when the order is created — simple, but stock is held
   indefinitely for abandoned carts.
2. Decrement only on successful payment — can oversell during the payment
   window.
3. A `held` reservation with a 15-minute TTL, released by a periodic job — the
   chosen option.

## Decision

Create `inventory_reservations` rows in status `held` with `expires_at = now +
15 min` inside the order transaction. Availability is computed as
`allocated - held(unexpired) - committed` by the `variant_availability` view, so
a held reservation immediately reduces what other buyers can take. On payment
the webhook flips `held → committed` (no expiry). A worker sweeps expired holds
every 60 seconds and moves any still-`awaiting_payment` order to `expired`.

A single periodic sweep is used rather than one delayed job per reservation:
per-reservation delayed jobs are numerous and awkward to cancel exactly, and a
60-second sweep is simple and accurate enough for this domain.

## Consequences

- No oversell and no indefinite holds.
- Inventory remains a computed value; no `UPDATE stock = stock - n` exists.
- Requires a worker process and a release job.
- Introduces the "reservation expires exactly as the webhook arrives" race,
  addressed in [ADR 0005](0005-webhook-source-of-truth.md): the webhook locks
  the order row and, if the hold was already released, either re-reserves or
  moves the order to `needs_attention` — never silently drops the payment.
