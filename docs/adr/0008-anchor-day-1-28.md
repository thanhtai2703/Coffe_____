# ADR 0008 — Constrain subscription anchor_day to 1–28

- Date: 2026-07-27
- Status: accepted

## Context

Monthly subscriptions bill on an "anchor day" of the month. If a customer
anchors on the 31st, most months have no 31st; February has only 28 (29 in a
leap year). Naive date math (`setMonth(month + 1)` on the 31st) rolls over into
the next month, and "clamp to the last day" makes the billing day wander
(31 → 28 → 28 → …), never returning to 31.

## Options Considered

1. **Allow any day 1–31 with clamp-to-end-of-month logic.** Handle 28/29/30/31,
   leap years, and the "don't get stuck at 28" rule. Correct but fiddly, and a
   rich source of off-by-one bugs.
2. **Constrain anchor_day to 1–28.** Every month has these days, so the anchor
   is always valid and never drifts. This is what Stripe and most SaaS billing
   systems do.

## Decision

Option 2. `anchor_day` is constrained to 1–28 by a DB CHECK constraint and by
the Zod schema. `nextBillingDate()` in `packages/contracts` therefore never has
to reason about end-of-month edge cases: `Math.min(anchorDay, 28)` is always a
real day. Weekly subscriptions have `anchor_day = NULL` and just add
`interval_count * 7` days.

Times are reckoned in `Asia/Ho_Chi_Minh` (UTC+7, no DST), so a fixed offset is
used rather than pulling in a timezone library.

## Consequences

- Billing-date logic is trivial, pure, and easy to test — including the February
  and leap-year cases — with no wandering anchor.
- A customer who wants "the 30th" cannot have it exactly; the deliberate
  simplicity is the trade-off, documented here so it reads as a decision, not an
  oversight.
