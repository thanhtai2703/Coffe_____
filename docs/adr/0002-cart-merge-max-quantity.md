# ADR 0002 - Merge Duplicate Cart Variants With MAX Quantity

- Date: 2026-07-24
- Status: accepted

## Context

Guest users can add items before login. After login, their guest cart must merge with the active user cart. The tricky case is when the same variant exists in both carts.

Example: a customer adds two bags on a work computer, later logs in at home, sees an old cart, and adds the same two bags again. Adding the quantities together may turn two intended bags into four.

## Options Considered

1. Sum quantities from guest and user carts.
2. Keep the user cart and discard the guest duplicate.
3. Use the maximum quantity from either cart.

## Decision

Use the maximum quantity for duplicate variants.

## Consequences

+ Better preserves the customer's likely intent.
+ Avoids accidental over-ordering after login.
+ Keeps merge idempotent: running the same merge again produces the same cart.
- A customer who truly wanted the sum must increase quantity manually after merge.
- The merge result must be shown to the customer when any quantity, price, or availability changes.
