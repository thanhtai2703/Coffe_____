# ADR 0007 — Snapshot data into orders instead of foreign keys

- Date: 2026-07-27
- Status: accepted

## Context

An order must render correctly for years: on the receipt, in the admin, in a
refund flow. But the products it references keep changing — prices are edited,
variants are deactivated, whole products get archived. If order lines join back
to `variants`/`products` to fetch name and price, a historical order silently
changes (or breaks) whenever the catalog changes underneath it.

## Options Considered

1. **Foreign keys only.** `order_items.variant_id → variants.id`, read name and
   price by join. Minimal storage, but the order's meaning drifts with the
   catalog, and a deleted variant orphans the line.
2. **Full snapshot at order time.** Copy sku, product name, variant label,
   image, unit price, line totals, batch id and roast date onto `order_items`
   when the order is created. Keep a nullable `variant_id` for convenience
   (ON DELETE SET NULL), but never depend on it for display or money.

## Decision

Option 2. `order_items` stores a complete snapshot; `variant_id` is nullable and
informational. The same applies to the shipping address (snapshotted onto the
order, no FK to `addresses`) and to subscription-generated orders. Money fields
are snapshotted as integers and guarded by CHECK constraints so a historical
order always reconciles.

## Consequences

- Orders are immutable historical records; editing or deleting a product never
  changes or breaks a past order.
- A refund or reprint years later works with no catalog lookup.
- Costs some duplicated storage, and a variant rename does not retroactively
  update old orders — which is the intended behaviour, not a bug.
- Subscriptions rely on this too: each cycle's order snapshots the price at
  billing time, so a mid-subscription price change only affects future cycles.
