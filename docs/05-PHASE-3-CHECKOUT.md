# Phase 3 — Checkout, Payment & Inventory ★

| | |
|---|---|
| **Thời lượng** | 4 tuần (~55h) |
| **Mục tiêu** | Khách mua được hàng thật. Không oversell. Không lệch một đồng |
| **Deliverable** | Mua bằng thẻ test, 20 request đồng thời không oversell, webhook idempotent |

---

> **Đây là phase quan trọng nhất của cả dự án.** Nếu bạn chỉ làm được 3 phase, hãy làm 3 phase đầu và dừng ở đây — bạn đã có một portfolio tốt hơn 90% ứng viên full-stack.
>
> Cũng là phase dễ mất động lực nhất. Chia làm 4 tuần rõ rệt, mỗi tuần có deliverable riêng chạy được.

---

## Lộ trình 4 tuần

```
Tuần 1  Inventory reservation + concurrency test    ← không có UI, chỉ backend + test
Tuần 2  Order creation + pricing engine + coupon
Tuần 3  Payment integration + webhook               ← khó nhất
Tuần 4  Checkout UI + email + hoàn thiện luồng
```

**Tuần 1 không có UI.** Bạn sẽ viết reservation service và test đồng thời cho nó. Nghe khô khan, nhưng nếu làm UI trước, bạn sẽ không bao giờ quay lại làm phần này cho đúng.

---

## 1. Data model

```sql
-- ============ INVENTORY RESERVATION ============
CREATE TABLE inventory_reservations (
  id           text PRIMARY KEY,              -- rsv_<ulid>
  variant_id   text NOT NULL REFERENCES variants,
  batch_id     text NOT NULL REFERENCES batches,
  order_id     text NOT NULL,                 -- FK thêm sau khi tạo orders
  quantity     int NOT NULL CHECK (quantity > 0),
  status       text NOT NULL,                 -- held | committed | released
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  released_at  timestamptz,
  committed_at timestamptz
);
-- index cho query tồn kho: chỉ đếm reservation còn hiệu lực
CREATE INDEX ON inventory_reservations (variant_id, status)
  WHERE status IN ('held', 'committed');
CREATE INDEX ON inventory_reservations (expires_at) WHERE status = 'held';

-- ============ ORDER ============
CREATE TABLE orders (
  id              text PRIMARY KEY,           -- ord_<ulid>
  number          text NOT NULL UNIQUE,       -- RX-2026-000123, hiển thị cho khách
  user_id         text REFERENCES users,      -- NULL = guest checkout
  cart_id         text REFERENCES carts,
  email           text NOT NULL,
  phone           text NOT NULL,
  status          text NOT NULL DEFAULT 'pending',
  -- SNAPSHOT địa chỉ, không FK — địa chỉ đổi thì đơn cũ vẫn đúng
  ship_recipient  text NOT NULL,
  ship_phone      text NOT NULL,
  ship_line1      text NOT NULL,
  ship_ward       text NOT NULL,
  ship_district   text NOT NULL,
  ship_province   text NOT NULL,
  ship_note       text,
  -- TIỀN: tất cả bigint VND, cộng lại phải khớp
  subtotal_vnd    bigint NOT NULL,   -- Σ (unit_price × qty)
  discount_vnd    bigint NOT NULL DEFAULT 0,
  shipping_vnd    bigint NOT NULL DEFAULT 0,
  total_vnd       bigint NOT NULL,
  refunded_vnd    bigint NOT NULL DEFAULT 0,
  coupon_code     text,
  reserve_expires_at timestamptz,
  placed_at       timestamptz,        -- lúc thanh toán thành công
  cancelled_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (total_vnd = subtotal_vnd - discount_vnd + shipping_vnd),
  CHECK (refunded_vnd <= total_vnd)
);
CREATE INDEX ON orders (user_id, created_at DESC);
CREATE INDEX ON orders (status) WHERE status IN ('paid','processing');

CREATE TABLE order_items (
  id               text PRIMARY KEY,
  order_id         text NOT NULL REFERENCES orders ON DELETE CASCADE,
  variant_id       text REFERENCES variants ON DELETE SET NULL,  -- có thể bị xóa
  -- SNAPSHOT ĐẦY ĐỦ — đơn hàng phải render được kể cả khi variant đã mất
  sku              text NOT NULL,
  product_name     text NOT NULL,
  variant_label    text NOT NULL,
  image_url        text,
  unit_price_vnd   bigint NOT NULL,
  quantity         int NOT NULL CHECK (quantity > 0),
  line_subtotal_vnd bigint NOT NULL,   -- unit_price × qty
  line_discount_vnd bigint NOT NULL DEFAULT 0,  -- ★ phần chiết khấu phân bổ về dòng này
  line_total_vnd   bigint NOT NULL,
  batch_id         text REFERENCES batches,
  roast_date       date,
  refunded_qty     int NOT NULL DEFAULT 0,
  CHECK (line_subtotal_vnd = unit_price_vnd * quantity),
  CHECK (line_total_vnd = line_subtotal_vnd - line_discount_vnd)
);

-- ============ ORDER TIMELINE (append-only) ============
CREATE TABLE order_events (
  id          bigserial PRIMARY KEY,
  order_id    text NOT NULL REFERENCES orders ON DELETE CASCADE,
  type        text NOT NULL,        -- created|payment_pending|paid|failed|...
  from_status text,
  to_status   text,
  actor_type  text NOT NULL,        -- customer|staff|system|webhook
  actor_id    text,
  payload     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON order_events (order_id, id);
-- Không có UPDATE, không có DELETE. Chỉ INSERT.

-- ============ PAYMENT ============
CREATE TABLE payments (
  id               text PRIMARY KEY,          -- pay_<ulid>
  order_id         text NOT NULL REFERENCES orders,
  provider         text NOT NULL,             -- stripe|payos
  provider_ref     text,                      -- payment_intent id
  amount_vnd       bigint NOT NULL,
  status           text NOT NULL,             -- created|pending|succeeded|failed|cancelled
  method           text,                      -- card|bank_transfer
  failure_code     text,
  failure_message  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;

-- ★ Bảng quan trọng nhất cho webhook idempotency
CREATE TABLE payment_events (
  id             bigserial PRIMARY KEY,
  provider       text NOT NULL,
  provider_event_id text NOT NULL,            -- evt_xxx từ Stripe
  type           text NOT NULL,
  payload        jsonb NOT NULL,               -- raw, để replay được
  signature_ok   boolean NOT NULL,
  processed_at   timestamptz,
  process_error  text,
  received_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)         -- ★ chặn xử lý trùng ở tầng DB
);

CREATE TABLE refunds (
  id           text PRIMARY KEY,
  order_id     text NOT NULL REFERENCES orders,
  payment_id   text NOT NULL REFERENCES payments,
  provider_ref text,
  amount_vnd   bigint NOT NULL CHECK (amount_vnd > 0),
  reason       text NOT NULL,
  status       text NOT NULL,        -- pending|succeeded|failed
  created_by   text REFERENCES users,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ============ COUPON ============
CREATE TABLE coupons (
  id                  text PRIMARY KEY,
  code                citext NOT NULL UNIQUE,
  type                text NOT NULL,   -- percentage|fixed_amount|free_shipping
  value               bigint NOT NULL, -- % (0-100) hoặc VND
  min_subtotal_vnd    bigint NOT NULL DEFAULT 0,
  max_discount_vnd    bigint,          -- trần cho loại percentage
  applies_to          jsonb,           -- {collectionIds:[], productIds:[]} NULL=tất cả
  usage_limit_total   int,
  usage_limit_per_user int DEFAULT 1,
  used_count          int NOT NULL DEFAULT 0,
  starts_at           timestamptz NOT NULL DEFAULT now(),
  ends_at             timestamptz,
  is_active           boolean NOT NULL DEFAULT true
);

CREATE TABLE coupon_redemptions (
  id         text PRIMARY KEY,
  coupon_id  text NOT NULL REFERENCES coupons,
  order_id   text NOT NULL REFERENCES orders,
  user_id    text REFERENCES users,
  email      text NOT NULL,
  amount_vnd bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, order_id)
);
```

### Hoàn thiện view tồn kho từ Phase 1

```sql
CREATE OR REPLACE VIEW variant_availability AS
SELECT
  ba.variant_id,
  ba.batch_id,
  b.roast_date,
  ba.quantity AS allocated,
  COALESCE(r.held, 0)      AS held,
  COALESCE(r.committed, 0) AS committed,
  ba.quantity - COALESCE(r.held,0) - COALESCE(r.committed,0) AS available
FROM batch_allocations ba
JOIN batches b ON b.id = ba.batch_id
LEFT JOIN (
  SELECT variant_id, batch_id,
         SUM(quantity) FILTER (WHERE status = 'held'
                               AND expires_at > now())      AS held,
         SUM(quantity) FILTER (WHERE status = 'committed')  AS committed
  FROM inventory_reservations
  GROUP BY variant_id, batch_id
) r ON r.variant_id = ba.variant_id AND r.batch_id = ba.batch_id
WHERE b.status IN ('planned', 'roasted');
```

---

## 2. Tuần 1 — Reservation & concurrency

### Vòng đời reservation

```
                  ┌─────────┐
   tạo order ────>│  held   │  TTL 15 phút
                  └────┬────┘
        payment ok ────┤──── TTL hết / khách hủy
                       │              │
                  ┌────▼─────┐   ┌────▼──────┐
                  │committed │   │ released  │
                  └────┬─────┘   └───────────┘
              refund/  │
              hủy đơn  ▼
                  ┌───────────┐
                  │ released  │
                  └───────────┘
```

- `held`: giữ tạm, có `expires_at`. Trừ vào `available`.
- `committed`: đã thanh toán. Trừ vào `available`, không hết hạn.
- `released`: đã nhả. Không trừ.

### Chống oversell — đây là phần code khó nhất dự án

Vấn đề: 2 request đồng thời, cùng đọc `available = 1`, cùng thấy đủ hàng, cùng tạo reservation → oversell.

Có 3 cách. Hiểu cả 3, chọn 1, ghi ADR.

**Cách A — Pessimistic lock trên batch_allocation (chọn cách này)**

```ts
async function reserve(tx, variantId: string, qty: number, orderId: string) {
  // 1. Lock TẤT CẢ allocation của variant này, theo thứ tự cố định (chống deadlock)
  const allocs = await tx.execute(sql`
    SELECT ba.id, ba.batch_id, ba.quantity, b.roast_date
    FROM batch_allocations ba
    JOIN batches b ON b.id = ba.batch_id
    WHERE ba.variant_id = ${variantId}
      AND b.status IN ('planned','roasted')
    ORDER BY b.roast_date ASC, ba.id ASC   -- ★ thứ tự cố định
    FOR UPDATE OF ba
  `);

  // 2. Tính available TRONG lock — con số này giờ đáng tin
  let remaining = qty;
  const created = [];

  for (const a of allocs) {
    const used = await sumActiveReservations(tx, variantId, a.batch_id);
    const available = a.quantity - used;
    if (available <= 0) continue;

    const take = Math.min(available, remaining);
    created.push(await insertReservation(tx, { ...a, quantity: take, orderId }));
    remaining -= take;
    if (remaining === 0) break;
  }

  // 3. Không đủ hàng → throw, transaction rollback, lock nhả
  if (remaining > 0) {
    throw new DomainError(ErrorCode.INSUFFICIENT_STOCK, {
      variantId, requested: qty, available: qty - remaining,
    });
  }
  return created;
}
```

Ba chi tiết bắt buộc:
1. **`ORDER BY` cố định** khi lock nhiều dòng. Không có nó, hai transaction lock theo thứ tự ngược nhau → deadlock.
2. **Lock tất cả variant trong đơn theo thứ tự `variant_id` tăng dần.** Đơn có 3 món, hai khách mua cùng 3 món thứ tự khác nhau → deadlock. Sort trước khi lock.
3. **FIFO theo `roast_date`**: bán lô cũ trước. Đây là quy tắc nghiệp vụ của cà phê, không phải chi tiết kỹ thuật.

**Cách B — Conditional update (optimistic)**
Giữ cột `reserved_count` trên allocation, `UPDATE ... WHERE reserved_count + ? <= quantity`, kiểm tra `rowCount`. Nhanh hơn, nhưng lại tạo ra 2 nguồn sự thật về tồn kho — mâu thuẫn với nguyên tắc ở `00-OVERVIEW.md`.

**Cách C — Serializable isolation**
Đúng về mặt lý thuyết nhưng phải xử lý serialization failure + retry ở mọi nơi. Quá nhiều chi phí cho dự án này.

### Test đồng thời — deliverable của tuần 1

```ts
it('không oversell khi 20 request tranh 5 đơn vị cuối', async () => {
  const variantId = await seedVariantWithStock(5);

  const results = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      request(app)
        .post('/v1/orders')
        .set('Idempotency-Key', `key-${i}`)
        .send({ items: [{ variantId, quantity: 1 }], ...shipping }),
    ),
  );

  const ok = results.filter(r => r.status === 'fulfilled' && r.value.status === 201);
  const conflict = results.filter(r => r.value?.status === 409);

  expect(ok).toHaveLength(5);         // ★ đúng 5, không hơn không kém
  expect(conflict).toHaveLength(15);

  const total = await sumHeldReservations(variantId);
  expect(total).toBe(5);
  const { available } = await getAvailability(variantId);
  expect(available).toBe(0);          // ★ không âm
});

it('nhả reservation hết hạn thì hàng quay lại', async () => {
  const variantId = await seedVariantWithStock(1);
  await createOrder({ variantId, qty: 1 });
  expect(await avail(variantId)).toBe(0);

  await advanceClock('16 minutes');    // dùng injectable Clock
  await runJob('release-expired-reservations');

  expect(await avail(variantId)).toBe(1);
});

it('race: reservation hết hạn ĐÚNG LÚC webhook payment về', async () => {
  // Đây là race điều kiện thật, xảy ra trong production
  // Kỳ vọng: webhook thắng nếu order còn awaiting_payment
  //          → re-reserve hoặc mark order cần can thiệp thủ công
});
```

Case thứ 3 là thứ phân biệt "làm cho chạy" và "làm cho đúng". Xử lý: khi webhook về, `SELECT ... FOR UPDATE` order row, kiểm tra reservation còn `held` không. Nếu đã `released`, thử reserve lại; nếu vẫn không đủ → chuyển order sang trạng thái `needs_attention` và alert admin, **không âm thầm bỏ qua**.

### Job nhả reservation

```ts
// BullMQ repeatable job, mỗi 60s
// (Không dùng delayed job riêng cho từng reservation — quá nhiều job,
//  và khó cancel đúng. Một job quét định kỳ đơn giản và đủ chính xác.)
async function releaseExpired() {
  const rows = await db.execute(sql`
    UPDATE inventory_reservations
    SET status = 'released', released_at = now()
    WHERE status = 'held' AND expires_at < now()
    RETURNING id, order_id
  `);
  // Chuyển order tương ứng sang 'expired' nếu vẫn awaiting_payment
}
```

---

## 3. Tuần 2 — Order & pricing engine

### Pricing engine — pure function

```ts
// lib/pricing.ts
export type PricingInput = {
  items: { variantId: string; quantity: number; unitPriceVnd: Vnd; collectionIds: string[] }[];
  coupon: Coupon | null;
  shippingRule: ShippingRule;
  province: string;
};

export type PricingResult = {
  lines: { variantId: string; subtotalVnd: Vnd; discountVnd: Vnd; totalVnd: Vnd }[];
  subtotalVnd: Vnd;
  discountVnd: Vnd;
  shippingVnd: Vnd;
  totalVnd: Vnd;
};

export function computePricing(input: PricingInput): PricingResult
```

**Thứ tự tính bắt buộc:**

```
1. line_subtotal = unit_price × qty          (integer, không làm tròn)
2. subtotal = Σ line_subtotal
3. Kiểm tra coupon hợp lệ (min_subtotal, thời gian, applies_to, usage)
4. Tính discount TỔNG:
     percentage    → floor(eligible_subtotal × value / 100), cap bởi max_discount
     fixed_amount  → min(value, eligible_subtotal)
     free_shipping → discount = 0, shipping = 0
5. PHÂN BỔ discount về từng dòng bằng allocate()  ← ★ chỗ dễ lệch tiền nhất
6. shipping = rule(subtotal - discount, province)
7. total = subtotal - discount + shipping
8. ASSERT: Σ line_total + shipping === total    ← invariant, throw nếu sai
```

Bước 5 là lý do `allocate()` tồn tại. Ví dụ: giảm 10% cho đơn 3 dòng 100.000₫ mỗi dòng → discount tổng 30.000₫, phân bổ 10.000 mỗi dòng. Nhưng đơn 100.000 + 100.000 + 99.999 → discount 29.999,9 → floor 29.999 → phân bổ sao cho tổng đúng 29.999. Không có `allocate()`, bạn sẽ lệch 1–2 đồng và các `CHECK` constraint trong DB sẽ từ chối insert. Đó là lý do tôi đặt CHECK constraint — để bug lộ ra ngay thay vì âm thầm sai.

Bước 8 chạy cả ở production (không chỉ test). Sai invariant tiền là lỗi phải crash, không phải log warning.

### Coupon validation

```ts
function validateCoupon(c: Coupon, ctx: { subtotal, userId, email, items, now }): Result<void, CouponError>
```

Test đủ 12 case: chưa `starts_at`, đã qua `ends_at`, `is_active=false`, dưới `min_subtotal`, vượt `usage_limit_total`, vượt `usage_limit_per_user` (theo user_id **và** theo email cho guest), `applies_to` không khớp món nào, khớp một phần, code sai hoa/thường (citext), khoảng trắng đầu cuối, percentage vượt trần, fixed_amount lớn hơn subtotal.

Racecondition ở coupon: 2 đơn dùng mã cuối cùng cùng lúc. Xử lý bằng conditional update trong transaction tạo order:

```sql
UPDATE coupons SET used_count = used_count + 1
WHERE id = ? AND (usage_limit_total IS NULL OR used_count < usage_limit_total)
RETURNING used_count;
-- rowCount = 0 → hết lượt → 409 COUPON_INVALID
```

### Luồng tạo order

```
POST /v1/orders  (Idempotency-Key bắt buộc)
│
├─ 1. Load cart + validate không rỗng
├─ 2. BEGIN TRANSACTION
├─ 3. Đọc lại giá HIỆN TẠI của mọi variant (không tin cart snapshot)
├─ 4. So sánh với snapshot → có đổi thì abort, trả 409 kèm diff
│      → FE hiện "giá đã thay đổi", bắt xác nhận, gọi lại với confirmPrice=true
├─ 5. Sort items theo variant_id (chống deadlock)
├─ 6. reserve() từng variant  → INSUFFICIENT_STOCK thì rollback hết
├─ 7. computePricing() → assert invariant
├─ 8. Consume coupon (conditional update)
├─ 9. INSERT orders + order_items (snapshot đầy đủ)
├─ 10. INSERT order_events(type='created')
├─ 11. Gán reservation.order_id
├─ 12. Đánh dấu cart status='converted'
├─ 13. COMMIT
└─ 14. Tạo payment intent (NGOÀI transaction — gọi network trong tx là sai)
       → trả { order, paymentClientSecret }
```

Bước 14 ngoài transaction là quan trọng: gọi HTTP tới Stripe bên trong transaction sẽ giữ lock DB suốt thời gian network latency. Nếu Stripe chậm 3 giây, bạn giữ lock tồn kho 3 giây.

Sinh `order.number`: dùng Postgres sequence, format `RX-2026-000123`. Không dùng `COUNT(*) + 1` (race condition).

---

## 4. Tuần 3 — Payment & webhook

### Luồng thanh toán

```
Client                API                  Stripe
  │                    │                     │
  │─POST /v1/orders───>│                     │
  │                    │─create intent──────>│
  │<──clientSecret─────│                     │
  │                    │                     │
  │─confirm card payment (Stripe.js)────────>│
  │<──redirect/3DS──────────────────────────>│
  │                    │                     │
  │                    │<───webhook──────────│  ★ NGUỒN SỰ THẬT
  │                    │  payment_intent.succeeded
  │─GET /orders/:id───>│                     │
  │<─status: paid──────│                     │
```

**Nguyên tắc số 1: webhook là nguồn sự thật, không phải client redirect.** Client có thể đóng tab, mất mạng, hoặc bị chặn redirect. Không bao giờ chuyển order sang `paid` dựa trên việc client báo thành công.

### Webhook handler — 4 vấn đề phải giải

```ts
@Post('/v1/webhooks/stripe')
async handle(@RawBody() raw: Buffer, @Headers('stripe-signature') sig: string) {
  // ─── VẤN ĐỀ 1: Verify signature (chống giả mạo) ───
  // Cần RAW body, chưa qua JSON parse. Cấu hình rawBody trong Nest.
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    await logInvalidWebhook(raw, sig);
    return { received: true };   // 200, không tiết lộ lý do
  }

  // ─── VẤN ĐỀ 2: Idempotency (Stripe retry, có thể gửi 5 lần) ───
  const inserted = await db.insert(paymentEvents)
    .values({ provider: 'stripe', providerEventId: event.id, type: event.type,
              payload: event, signatureOk: true })
    .onConflictDoNothing()
    .returning();

  if (inserted.length === 0) return { received: true };  // đã xử lý → bỏ qua

  // ─── VẤN ĐỀ 3: Xử lý trong transaction, có lock order ───
  try {
    await db.transaction(async (tx) => {
      const order = await tx.select().from(orders)
        .where(eq(orders.id, orderId)).for('update');   // ★ lock

      switch (event.type) {
        case 'payment_intent.succeeded': await onPaid(tx, order, event); break;
        case 'payment_intent.payment_failed': await onFailed(tx, order, event); break;
        case 'charge.refunded': await onRefunded(tx, order, event); break;
        default: /* ghi nhận, không xử lý */ break;
      }
    });
    await markProcessed(event.id);
  } catch (err) {
    await markError(event.id, err);
    throw err;   // 500 → Stripe sẽ retry
  }

  // ─── VẤN ĐỀ 4: Side effect NGOÀI transaction, qua queue ───
  await queue.add('send-order-confirmation', { orderId });

  return { received: true };
}
```

### Vấn đề 5: Webhook đến sai thứ tự

Stripe **không đảm bảo thứ tự**. Bạn có thể nhận `charge.refunded` trước `payment_intent.succeeded`.

Giải: mọi handler phải **idempotent và không phụ thuộc thứ tự**. Cách làm:

```ts
async function onPaid(tx, order, event) {
  if (order.status === 'paid' || order.status === 'processing') return;  // đã xử lý
  if (['cancelled', 'expired'].includes(order.status)) {
    // Thanh toán về sau khi đơn đã hủy → PHẢI hoàn tiền tự động
    await queue.add('auto-refund', { orderId: order.id, reason: 'order_already_cancelled' });
    await insertEvent(tx, order.id, 'payment_after_cancel');
    return;
  }
  assertTransition(order.status, 'paid');
  // ...
}
```

Case "thanh toán về sau khi đơn đã hủy" xảy ra thật: khách thanh toán ở giây thứ 899, reservation hết hạn ở giây 900, webhook về ở giây 901. Phải có xử lý, không được để tiền của khách trôi.

### `onPaid` làm gì

```
1. assertTransition(status → 'paid')
2. UPDATE orders SET status='paid', placed_at=now()
3. UPDATE inventory_reservations SET status='committed' WHERE order_id=?
4. UPDATE payments SET status='succeeded', method=..., provider_ref=...
5. INSERT order_events(type='paid', actor_type='webhook')
6. Nếu batch hết hàng hoàn toàn → UPDATE batches SET status='depleted'
```

Bước 3 là chỗ `held` → `committed`. Từ đây reservation không hết hạn nữa.

### Testing webhook

```bash
stripe listen --forward-to localhost:3001/v1/webhooks/stripe
stripe trigger payment_intent.succeeded
```

Nhưng test tự động thì tự sinh payload + sign bằng `stripe.webhooks.generateTestHeaderString`:

```ts
it('webhook trùng lặp chỉ xử lý một lần', async () => {
  const order = await seedAwaitingPayment();
  const payload = buildSucceededEvent(order);

  for (let i = 0; i < 3; i++) {
    const res = await postWebhook(payload);      // cùng event.id
    expect(res.status).toBe(200);
  }

  const events = await getOrderEvents(order.id);
  expect(events.filter(e => e.type === 'paid')).toHaveLength(1);  // ★
  expect(await countQueuedJobs('send-order-confirmation')).toBe(1);
  expect((await getOrder(order.id)).status).toBe('paid');
});

it('signature sai bị từ chối', async () => {
  const res = await postWebhookWithBadSig(payload);
  expect(await getOrder(order.id)).toHaveProperty('status', 'awaiting_payment');
});

it('refunded về trước succeeded vẫn cho kết quả đúng', async () => { /* ... */ });
```

---

## 5. Tuần 4 — Checkout UI

### Luồng 3 bước, state trong URL

```
/checkout/information  → email, địa chỉ giao hàng
/checkout/shipping     → chọn phương thức giao
/checkout/payment      → Stripe Payment Element
/orders/[number]/confirmation
```

Yêu cầu UX:
- Guest checkout: chỉ cần email + địa chỉ, không bắt tạo tài khoản. Sau khi mua xong mới gợi ý "đặt mật khẩu để theo dõi đơn"
- Đã login: địa chỉ đã lưu chọn nhanh
- Order summary sticky bên phải (desktop), collapse ở trên (mobile)
- **Đếm ngược reservation**: "Giữ hàng cho bạn trong 14:32" — hết thì hiện dialog, cho tạo lại đơn
- Nút thanh toán disable khi đang submit, có spinner. Bấm 2 lần chỉ tạo 1 đơn (idempotency key sinh 1 lần khi mount)
- Lỗi thẻ hiển thị bằng tiếng Việt, không phải message thô của Stripe
- Rời trang giữa checkout → `beforeunload` cảnh báo

### Trang khách hàng

```
/orders                    Danh sách đơn của tôi
/orders/[number]           Chi tiết + timeline
/orders/lookup             ★ Guest tra đơn bằng email + số đơn
```

`/orders/lookup` quan trọng: guest không có tài khoản, phải có đường tra đơn. Bảo mật bằng cách yêu cầu đúng cả email + order number, và rate limit 5 lần/phút/IP.

### Email transaction

Dùng React Email + Resend, gửi qua BullMQ (không gửi trực tiếp trong request):

| Email | Trigger |
|---|---|
| Xác nhận đơn | order → paid |
| Thanh toán thất bại | payment failed |
| Đơn đã gửi | order → shipped (Phase 4) |
| Hoàn tiền | refund succeeded |

Job phải idempotent: bảng `sent_emails (order_id, type)` unique, tránh gửi 2 lần khi job retry.

---

## 6. Definition of Done

**Tồn kho & concurrency**
- [ ] Test 20 request tranh 5 đơn vị → đúng 5 thành công, `available` không âm
- [ ] Test đơn nhiều món, 2 khách thứ tự khác nhau → không deadlock
- [ ] Reservation hết hạn được nhả, hàng quay lại
- [ ] FIFO theo `roast_date`
- [ ] Case "reservation hết hạn đúng lúc webhook về" có xử lý rõ ràng, có test
- [ ] Không tồn tại query nào dạng `UPDATE stock = stock - n`

**Tiền**
- [ ] `computePricing` pure, coverage 100%, property test invariant
- [ ] CHECK constraint về tiền tồn tại trong DB và chưa từng bị vi phạm
- [ ] Discount phân bổ về dòng, tổng khớp tuyệt đối
- [ ] 12 case coupon có test
- [ ] Coupon race condition có test

**Payment**
- [ ] Order chuyển `paid` **chỉ** qua webhook, không qua client callback
- [ ] Signature verify với raw body
- [ ] Gửi cùng event 3 lần → 1 `order_events`, 1 email
- [ ] Signature sai → order không đổi
- [ ] Webhook sai thứ tự có test
- [ ] Thanh toán về sau khi đơn đã hủy → tự động hoàn tiền
- [ ] `payment_events` lưu raw payload, replay được

**Order & UX**
- [ ] Mọi chuyển trạng thái qua `assertTransition`, không có UPDATE status trực tiếp
- [ ] `order_events` không có UPDATE/DELETE nào trong codebase
- [ ] Idempotency-Key hoạt động: bấm mua 2 lần → 1 đơn
- [ ] Guest checkout hoàn chỉnh + tra đơn được
- [ ] Đếm ngược reservation hiển thị đúng
- [ ] E2E: mua hàng bằng thẻ test `4242 4242 4242 4242` từ đầu đến cuối
- [ ] E2E: thẻ bị từ chối `4000 0000 0000 0002` → thông báo rõ, giỏ hàng còn nguyên

**Tài liệu**
- [ ] ADR: reservation TTL thay vì trừ trực tiếp
- [ ] ADR: chọn pessimistic lock, và vì sao không chọn 2 cách kia
- [ ] ADR: webhook là nguồn sự thật
- [ ] Sequence diagram luồng thanh toán trong README

---

## Backlog

- Thanh toán COD (đơn giản hơn nhưng cần xác nhận thủ công)
- Tính phí ship theo khối lượng thật + API GHN
- Thuế VAT, hóa đơn điện tử
- Partial fulfillment (giao từng phần)
- 3DS/SCA edge case
