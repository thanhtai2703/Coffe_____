# ADR 0004 — Pessimistic row locks for reservation, not optimistic or serializable

- Date: 2026-07-26
- Status: accepted

## Context

Two concurrent requests can both read `available = 1`, both believe there is
enough stock, and both create a reservation — an oversell. We need a
concurrency-control strategy for the reserve step that makes oversell provably
impossible, including 20 requests racing for the last 5 units.

## Options Considered

**A. Pessimistic lock on `batch_allocations` (chosen).**
`SELECT ... FOR UPDATE OF ba` on every allocation of the variant, in a fixed
order, then compute `available` *inside* the lock. Concurrent transactions
serialize on the row locks, so each sees an up-to-date count.

**B. Optimistic conditional update.** Keep a `reserved_count` column and
`UPDATE ... WHERE reserved_count + n <= quantity`, checking `rowCount`. Faster,
but it reintroduces a second, mutable source of truth for stock, which
contradicts the core principle in `00-OVERVIEW.md` (inventory is computed, never
a stored number that is decremented).

**C. Serializable isolation.** Correct in theory but forces serialization-failure
handling and retry loops everywhere. Too much operational cost for this project.

## Decision

Option A. `InventoryRepository.reserve()`:

1. Locks all of the variant's allocations with `ORDER BY roast_date ASC, id ASC`
   and `FOR UPDATE OF ba`. The fixed order prevents two transactions from taking
   the same locks in opposite orders (single-variant deadlock).
2. The order service reserves variants **sorted by `variant_id` ascending**, so
   two multi-item orders can never deadlock against each other (multi-variant
   deadlock).
3. Consumes oldest roast first (FIFO by `roast_date`) — a coffee business rule.
4. Computes `available` under the lock and throws `INSUFFICIENT_STOCK` if short,
   rolling back the whole order transaction and releasing every lock, so no
   partial reservation survives.

## Consequences

- Oversell is impossible; a concurrent test of 20 requests for 5 units yields
  exactly 5 successes and `available` never goes negative.
- The two fixed orderings (roast_date/id within a variant, variant_id across the
  order) are mandatory — removing either can deadlock.
- Reservation holds row locks for the duration of the order transaction, which
  is why the payment-intent network call is made **after** commit, never inside
  it.
