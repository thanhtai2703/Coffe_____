# ADR 0001 - Use Inventory Availability View Instead Of Variant Stock Column

- Date: 2026-07-24
- Status: accepted

## Context

Phase 1 needs to show whether each product variant is available, low, sold out, or pre-order. Later phases will add reservations, paid order items, refunds, and reservation release jobs. If we store a mutable `stock` number on `variants`, that value becomes a second source of truth as soon as orders and reservations exist.

## Options Considered

1. Add `variants.stock_quantity`.
2. Store only batch allocations and compute availability from allocation, reservation, and sold quantities.
3. Cache availability in Redis but still compute it from immutable database facts.

## Decision

Use immutable `batch_allocations.quantity` and expose `variant_availability` as a database view. In Phase 1, the view returns `available = allocated`. In Phase 3, reservation and sold joins can be added without changing public catalog reads.

## Consequences

+ The catalog cannot accidentally oversell by mutating a stale variant stock column.
+ The API can show current stock, low stock, sold out, and pre-order from one read path.
- Phase 3 must extend the view carefully when reservations and paid order items are added.
- Fast reads may later need a short Redis cache, but the database remains the source of truth.
