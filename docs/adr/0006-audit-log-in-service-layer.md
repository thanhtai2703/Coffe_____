# ADR 0006 — Audit log written in the service layer, permissions enforced server-side

- Date: 2026-07-26
- Status: accepted

## Context

The admin panel performs sensitive mutations: refunds, price changes, staff
role changes, product edits. We need (1) an audit trail of who did what, with
before/after, and (2) authorization that a hidden button cannot be the only
thing standing between a `staff` user and an owner-only action.

## Options Considered — audit log

1. **Database triggers** on each table. Captures every change, but a trigger
   cannot see the request's actor (`actor_id`, IP, user-agent). We would only
   know *what* changed, not *who* changed it.
2. **Service-layer writes.** The service already has the authenticated actor
   from request context, so it can record actor + before/after + IP together,
   inside the same transaction as the change.

## Decision — audit log

Option 2. `AuditService.log()` accepts the actor and an optional transaction
handle, so the audit row commits atomically with the mutation it records
(a refund and its audit entry either both land or neither does). Every admin
mutation calls it: `order.refund`, `order.fulfill`, `product.update`,
`variant.update`, `coupon.create`, `allocation.update`, `staff.set_role`.

## Decision — permissions

Authorization is enforced by `PermissionGuard` at the controller, driven by a
`@RequirePermission('...')` decorator and a pure `permissionsFor(role)` table in
`packages/contracts`. Owner-only actions (`orders.refund`, `products.price`,
`staff.manage`, `audit.view`) 403 for a `staff` token even though the same
permission map hides the buttons in the UI. Hiding a button is UX; the guard is
the security boundary — proven by tests that call the API directly with a
`staff` token and assert 403.

## Consequences

- Full attribution: every sensitive change has actor, IP, user-agent,
  before/after JSON, queryable by entity or by actor.
- The permission map is shared FE/BE from one source, so the UI and the guard
  can never drift apart.
- Reads are not audited (only mutations), keeping the log signal-dense.
- A future need to audit changes made outside the app (raw SQL) would not be
  captured — acceptable, since the DoD is "operate entirely through the UI".
