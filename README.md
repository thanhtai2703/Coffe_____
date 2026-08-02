# Rang Xay — Bộ tài liệu kế hoạch

Kế hoạch phát triển một nền tảng e-commerce cho roastery cà phê đặc sản, thiết kế cho người có nền DevOps/Cloud chuyển sang full-stack.

## Phase 1 codebase

This repository now contains the Phase 1 catalog skeleton:

- `apps/api`: NestJS API with `/v1/health`, `/v1/ready`, products, variants, collections, and facets.
- `apps/web`: Next.js App Router storefront with home, PLP, collection, and PDP routes.
- `packages/contracts`: shared error codes, catalog/cart/auth types, URL filter parsing, cursor helpers, stock status, variant-picker logic, and pure cart merge logic.
- `infra/compose.yml`: local Postgres + Redis.
- `docs/adr/0001-inventory-availability-view.md`: inventory view decision.
- `docs/adr/0002-cart-merge-max-quantity.md`: cart merge duplicate quantity decision.
- `docs/adr/0003-reservation-ttl.md`: reservation TTL vs. direct stock decrement.
- `docs/adr/0004-pessimistic-lock-reservation.md`: pessimistic lock vs. optimistic/serializable.
- `docs/adr/0005-webhook-source-of-truth.md`: payment webhook is the source of truth.
- `docs/adr/0006-audit-log-in-service-layer.md`: audit log in service layer + server-side permissions.
- `docs/adr/0007-snapshot-order-data.md`: snapshot into orders instead of foreign keys.
- `docs/adr/0008-anchor-day-1-28.md`: constrain subscription anchor_day to 1–28.

Run locally:

```bash
pnpm install
docker compose -f infra/compose.yml up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Default URLs:

- Web: `http://localhost:3000`
- API: `http://localhost:3001/v1/health`

Phase 2 cart/auth routes:

- `POST /v1/auth/register`
- `POST /v1/auth/login`
- `POST /v1/auth/refresh`
- `POST /v1/auth/logout`
- `GET /v1/auth/me`
- `GET /v1/cart`
- `POST /v1/cart/items`
- `PATCH /v1/cart/items/:id`
- `DELETE /v1/cart/items/:id`
- `DELETE /v1/cart`
- `POST /v1/cart/merge`
- `GET|POST|PATCH|DELETE /v1/addresses`

Phase 3 checkout/payment routes:

- `POST /v1/orders` (requires `Idempotency-Key`)
- `GET /v1/orders` (my orders)
- `GET /v1/orders/:number`
- `POST /v1/orders/lookup` (guest lookup by email + number)
- `POST /v1/webhooks/stripe` (signed, raw-body)
- `POST /v1/payments/simulate` (dev-only, drives the webhook path)

Web routes: `/checkout`, `/orders`, `/orders/[number]`, `/orders/[number]/confirmation`, `/orders/lookup`.

Phase 4 admin routes (all under `/v1/admin`, guarded by `PermissionGuard`):

- `GET /v1/admin/dashboard`
- `GET /v1/admin/orders`, `GET /v1/admin/orders/:number`
- `POST /v1/admin/orders/:number/fulfillments|refunds|cancel|notes`
- `GET|POST /v1/admin/products`, `PATCH /v1/admin/products/:id`, `PATCH /v1/admin/variants/:id`
- `GET|POST /v1/admin/batches`, `PATCH /v1/admin/allocations/:id`, `POST /v1/admin/batches/:id/deplete`
- `GET /v1/admin/inventory`
- `GET|POST /v1/admin/coupons`, `PATCH /v1/admin/coupons/:id`
- `GET|POST /v1/admin/staff`, `GET /v1/admin/audit/:entityType/:entityId`

Admin web: `/admin` (dashboard), `/admin/orders`, `/admin/orders/[number]`, `/admin/products`, `/admin/products/new`, `/admin/batches`, `/admin/inventory`, `/admin/coupons`.

Seeded admin logins (dev only): `owner@rangxay.local` / `owner12345`, `staff@rangxay.local` / `staff12345`.

Phase 5 subscription & search routes:

- `POST /v1/subscriptions` (subscribe), `GET /v1/subscriptions`, `GET /v1/subscriptions/:id`
- `POST /v1/subscriptions/:id/{skip|pause|resume|items|reschedule|cancel|payment-method}`
- `GET /v1/search?q=...` (full-text, Vietnamese accent-folding + typo tolerance)
- `GET /v1/admin/subscriptions`, `GET /v1/admin/subscriptions/metrics`, `POST /v1/admin/subscriptions/:id/retry`

Web routes: `/account/subscriptions`, `/account/subscriptions/[id]`, PDP subscribe option, `⌘K` search palette, `/admin/subscriptions`.

### Recurring billing

The worker (`pnpm --filter @rangxay/api dev:worker`) runs an hourly
`process-due-subscriptions` sweep. Idempotency is enforced twice: the worker
fans out one job per subscription, and each cycle is claimed via
`UNIQUE (subscription_id, cycle_number)` — a cron that runs twice still bills
once. Failed charges enter dunning (retry after 3/5/7 days, cancel on the 4th
failure); an out-of-stock cycle defers 24h without charging. Billing dates are
computed by the pure `nextBillingDate()` against an injectable `Clock`, so the
whole engine is testable by advancing a `FakeClock`.

## Payment flow (webhook is the source of truth)

```mermaid
sequenceDiagram
    participant C as Client
    participant A as NestJS API
    participant P as Provider (Stripe-style)
    participant W as Worker

    C->>A: POST /v1/orders (Idempotency-Key)
    Note over A: TX: reserve (FOR UPDATE), price, consume coupon,<br/>insert order + items + event, mark cart converted
    A->>P: create payment intent (after commit)
    A-->>C: 201 { order, payment.clientSecret }
    C->>P: confirm card payment
    P-->>A: webhook payment_intent.succeeded  (SOURCE OF TRUTH)
    Note over A: verify signature (raw body) → dedupe on event id<br/>→ TX lock order row → held→committed → status=paid<br/>→ append event
    A->>W: enqueue send-order-confirmation (after commit)
    C->>A: GET /v1/orders/:number
    A-->>C: status: paid

    Note over A,W: expiry race — hold expires at 900s, payment webhook at 901s:<br/>onPaid sees cancelled/expired → enqueue auto-refund, never drops payment
```

## Thứ tự đọc

| File | Nội dung | Khi nào đọc |
|---|---|---|
| `00-OVERVIEW.md` | Vấn đề, người dùng, domain model, roadmap, ranh giới infra | Đọc đầu tiên, đọc lại mỗi khi mất phương hướng |
| `01-ARCHITECTURE.md` | Convention, API contract, xử lý tiền, chiến lược test, ADR | Đọc một lần trước Phase 0, tra cứu suốt dự án |
| `02-PHASE-0-SETUP.md` | Monorepo, CI/CD, deploy — 1 tuần | Tuần 1 |
| `03-PHASE-1-CATALOG.md` | Data model product/variant/batch, PLP, PDP, SEO — 3 tuần | Tuần 2–4 |
| `04-PHASE-2-CART.md` | Auth, guest cart, merge logic — 2 tuần | Tuần 5–6 |
| `05-PHASE-3-CHECKOUT.md` | ★ Reservation, concurrency, pricing, payment webhook — 4 tuần | Tuần 7–10 |
| `06-PHASE-4-ADMIN.md` | Admin panel, fulfillment, refund, dashboard — 3 tuần | Tuần 11–13 |
| `07-PHASE-5-SUBSCRIPTION.md` | Recurring billing, dunning, polish, portfolio — 3 tuần | Tuần 14–16 |

## Cách dùng bộ tài liệu này

**Mỗi phase file có cùng cấu trúc**, theo đúng flow một full-stack dev làm khi thiết kế feature:

```
Mục tiêu & deliverable
  → Data model (DDL + lý do thiết kế)
    → API contract
      → Business logic (pure function trước, service sau)
        → Frontend (rendering strategy, component khó)
          → Test (unit → integration → e2e)
            → Definition of Done (checklist)
              → Backlog (những gì cố tình cắt)
```

Thứ tự này có chủ đích: **dữ liệu trước, API sau, UI cuối.** Đây là điểm khác biệt lớn nhất so với cách một người frontend hoặc một người mới thường làm (bắt đầu từ giao diện). Mô hình dữ liệu sai thì mọi thứ phía trên phải viết lại.

**Copy các file này vào `docs/plan/` trong repo** và cập nhật khi thực tế lệch kế hoạch. Đánh dấu checkbox trong Definition of Done khi hoàn thành — đây cũng là log tiến độ của bạn.

## Ba nguyên tắc xuyên suốt

1. **Deploy từ Phase 0**, không phải cuối dự án. Mọi feature đều đi qua đúng pipeline.
2. **Logic khó phải là pure function.** Tính tiền, merge cart, state transition, tính ngày — tách khỏi Nest, khỏi DB, test trong 1ms. Đây là nguyên tắc quan trọng nhất.
3. **Infra ≤ 15% thời gian.** Đọc `00-OVERVIEW.md` mục 8 mỗi khi thấy mình muốn cài Kubernetes.

## Nếu chỉ làm được một phần

Ưu tiên: **Phase 0 → 1 → 2 → 3**. Xong Phase 3 là bạn đã có portfolio mạnh hơn phần lớn ứng viên full-stack, vì bạn có test chứng minh không oversell và webhook idempotent — hai thứ hầu như không ai làm.

Nếu còn sức, Phase 4 (admin) đáng làm hơn Phase 5, vì nó là nơi thể hiện năng lực UI phức tạp.
