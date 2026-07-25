# Phase 5 — Subscription & Polish

| | |
|---|---|
| **Thời lượng** | 3 tuần (~40h) |
| **Mục tiêu** | Doanh thu lặp lại + hoàn thiện sản phẩm đến mức có thể đưa vào portfolio |
| **Deliverable** | Subscription chạy qua ≥ 2 kỳ thật, có dunning; search; review; README hoàn chỉnh |

---

## Vì sao subscription là feature đắt giá nhất

Recurring billing là thứ hầu như không có trong portfolio e-commerce nào. Nó đòi hỏi bạn giải quyết một lớp vấn đề mới:

- **Thời gian là input**: logic phụ thuộc "hôm nay là ngày nào", nên phải test được bằng cách tua thời gian
- **Thất bại là bình thường**: thẻ hết hạn, không đủ tiền — không phải exception, mà là một nhánh nghiệp vụ có quy trình riêng (dunning)
- **Trạng thái dài hạn**: subscription sống nhiều tháng, phải chịu được việc giá đổi, sản phẩm bị ngừng bán, khách đổi thẻ
- **Idempotency ở tầng cron**: cron chạy 2 lần (do deploy trùng, do retry) không được tạo 2 đơn

Nếu bạn làm được phần này, bạn có thứ để nói trong 20 phút phỏng vấn.

---

## 1. Data model

```sql
CREATE TABLE subscriptions (
  id              text PRIMARY KEY,          -- sub_<ulid>
  user_id         text NOT NULL REFERENCES users,
  status          text NOT NULL,             -- active|paused|past_due|cancelled|expired
  -- Chu kỳ
  interval_unit   text NOT NULL,             -- week|month
  interval_count  int NOT NULL DEFAULT 1,    -- mỗi 2 tuần → unit=week, count=2
  -- Mốc thời gian
  anchor_day      int,                       -- ngày trong tháng (1-28), NULL cho week
  next_billing_at timestamptz NOT NULL,
  current_cycle   int NOT NULL DEFAULT 0,
  -- Snapshot giao hàng (đổi được, không FK)
  ship_recipient  text NOT NULL,
  ship_phone      text NOT NULL,
  ship_line1      text NOT NULL,
  ship_ward       text NOT NULL,
  ship_district   text NOT NULL,
  ship_province   text NOT NULL,
  -- Thanh toán
  payment_method_ref text,                   -- Stripe payment_method id
  discount_percent   int NOT NULL DEFAULT 5, -- ưu đãi cho khách đăng ký
  -- Dunning
  failed_attempts int NOT NULL DEFAULT 0,
  last_failure_at timestamptz,
  -- Lifecycle
  started_at      timestamptz NOT NULL DEFAULT now(),
  paused_until    timestamptz,
  cancelled_at    timestamptz,
  cancel_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (anchor_day IS NULL OR anchor_day BETWEEN 1 AND 28)
);
CREATE INDEX ON subscriptions (next_billing_at) WHERE status IN ('active','past_due');

CREATE TABLE subscription_items (
  id             text PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
  variant_id     text NOT NULL REFERENCES variants,
  quantity       int NOT NULL CHECK (quantity > 0),
  UNIQUE (subscription_id, variant_id)
);

-- ★ Bảng then chốt cho idempotency của cron
CREATE TABLE subscription_cycles (
  id           text PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
  cycle_number int NOT NULL,
  scheduled_at timestamptz NOT NULL,
  status       text NOT NULL,       -- scheduled|skipped|processing|succeeded|failed
  order_id     text REFERENCES orders,
  attempt_count int NOT NULL DEFAULT 0,
  last_error   text,
  processed_at timestamptz,
  UNIQUE (subscription_id, cycle_number)    -- ★ cron chạy 2 lần cũng chỉ 1 kỳ
);

CREATE TABLE subscription_events (
  id         bigserial PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
  type       text NOT NULL,   -- created|cycle_billed|payment_failed|skipped|paused|...
  actor_type text NOT NULL,
  payload    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
```

### Vì sao cần bảng `subscription_cycles`

Đây là câu trả lời cho "cron chạy 2 lần thì sao". Tất cả nằm ở `UNIQUE (subscription_id, cycle_number)`:

```ts
// Bước đầu tiên của việc xử lý một kỳ — luôn luôn là insert này
const cycle = await db.insert(subscriptionCycles)
  .values({ subscriptionId: sub.id, cycleNumber: sub.currentCycle + 1,
            scheduledAt: sub.nextBillingAt, status: 'processing' })
  .onConflictDoNothing()
  .returning();

if (cycle.length === 0) {
  logger.info({ subId: sub.id }, 'cycle already processed, skipping');
  return;   // ★ instance thứ 2 của cron dừng ở đây
}
```

Không cần distributed lock, không cần Redis lock. Một unique constraint giải quyết toàn bộ vấn đề. Đây là pattern nên nhớ.

---

## 2. Tuần 1 — Subscription core

### Tính `next_billing_at` — bài toán ngày tháng

```ts
// lib/billing-schedule.ts — pure, nhận Clock injected
export function nextBillingDate(
  from: Date, unit: 'week' | 'month', count: number, anchorDay?: number, tz = 'Asia/Ho_Chi_Minh'
): Date
```

Test case bắt buộc — đây là chỗ mọi người viết bug:

```
week, 1,  từ 2026-07-24  → 2026-07-31
week, 2,  từ 2026-07-24  → 2026-08-07
month, 1, anchor 15, từ 2026-07-20 → 2026-08-15
month, 1, anchor 31, từ 2026-01-31 → 2026-02-28   ← tháng 2!
month, 1, anchor 31, từ 2026-01-31 → ... → 2026-03-31 (không kẹt ở 28)
month, 1, anchor 29, năm nhuận 2028-02-29
```

**Giải pháp cho vấn đề tháng 2:** giới hạn `anchor_day` ở 1–28 (đã có CHECK constraint). Đó là cách Stripe và hầu hết SaaS làm, và nó đơn giản hơn việc xử lý mọi edge case của "ngày 31". Ghi vào ADR — sự đơn giản có chủ đích là một quyết định thiết kế đáng ghi lại.

Timezone: shop bán ở Việt Nam, `next_billing_at` lưu UTC nhưng tính theo `Asia/Ho_Chi_Minh` (UTC+7, không có DST — nhẹ hơn nhiều so với các nước khác). Dùng `date-fns-tz` hoặc `Temporal` nếu Node đã hỗ trợ.

`Clock` phải là injectable service:

```ts
// lib/clock.ts
export abstract class Clock { abstract now(): Date; }
export class SystemClock extends Clock { now() { return new Date(); } }
export class FakeClock extends Clock {
  constructor(private t: Date) { super(); }
  now() { return this.t; }
  advance(ms: number) { this.t = new Date(this.t.getTime() + ms); }
}
```

Không có cái này, bạn không thể test subscription. Đừng dùng `new Date()` trực tiếp ở bất kỳ đâu trong logic nghiệp vụ.

### Đăng ký từ PDP

```
┌──────────────────────────────────────────┐
│ ( ) Mua một lần            350.000₫      │
│ (•) Đăng ký định kỳ        332.500₫ -5%  │
│      Tần suất: [Mỗi tháng ▾]             │
│      • Giảm 5% mọi đơn                   │
│      • Luôn nhận cà phê mới rang         │
│      • Bỏ qua hoặc hủy bất cứ lúc nào    │
│                                          │
│      Kỳ đầu giao: khoảng 28/07           │
│      Kỳ tiếp theo: 28/08                 │
└──────────────────────────────────────────┘
```

Kỳ đầu đi qua checkout bình thường (Phase 3), nhưng lưu `payment_method` để dùng lại. Với Stripe: `setup_future_usage: 'off_session'` khi tạo payment intent.

### Trang quản lý của khách — `/account/subscriptions/[id]`

```
Đăng ký #sub_01H...          ● Đang hoạt động

Cà phê      Cầu Đất Honey · 500g · Phin  × 1    [Đổi]
Tần suất    Mỗi tháng                            [Đổi]
Kỳ tới      28/08/2026 · 332.500₫               [Đổi ngày]
Giao đến    12 Nguyễn Huệ, Q1, TP.HCM           [Đổi]
Thẻ         Visa •••• 4242                       [Đổi]

[Bỏ qua kỳ tới]  [Tạm dừng]  [Hủy đăng ký]

Lịch sử
● 28/07  Kỳ 1 — đã giao       RX-2026-000123
● 28/06  Đăng ký được tạo
```

Các hành động và ý nghĩa:

| Hành động | Xử lý |
|---|---|
| **Bỏ qua kỳ tới** | Tạo cycle `status='skipped'`, đẩy `next_billing_at` sang kỳ sau. Không thu tiền |
| **Tạm dừng** | `status='paused'`, `paused_until`. Job bỏ qua các sub paused. Tự resume khi hết hạn |
| **Đổi sản phẩm** | Cập nhật `subscription_items`. Kỳ tới dùng cấu hình mới, kỳ đã tạo không đổi |
| **Đổi ngày** | Cho phép dời tối đa 14 ngày, không được dời về quá khứ |
| **Hủy** | `status='cancelled'`. Vẫn giao kỳ đã thanh toán. Hỏi lý do (khảo sát, và là data thật để phân tích churn) |

Nút Hủy nên có bước giữ khách: "Bạn có muốn tạm dừng 1 tháng thay vì hủy?" — nhưng chỉ hỏi một lần, không làm khó. Dark pattern là điểm trừ, không phải điểm cộng.

---

## 3. Tuần 2 — Recurring billing & dunning

### Cron sinh đơn

```ts
// BullMQ repeatable: mỗi giờ (không phải mỗi ngày — để lỗi lộ ra sớm)
async function processDueSubscriptions() {
  const due = await db.select().from(subscriptions)
    .where(and(
      inArray(subscriptions.status, ['active', 'past_due']),
      lte(subscriptions.nextBillingAt, clock.now()),
      isNull(subscriptions.pausedUntil),
    ))
    .limit(100);

  // Fan-out thành job riêng cho từng sub → 1 sub lỗi không chặn 99 sub kia
  for (const sub of due) {
    await queue.add('process-subscription-cycle',
      { subscriptionId: sub.id, cycleNumber: sub.currentCycle + 1 },
      { jobId: `${sub.id}:${sub.currentCycle + 1}` });  // ★ jobId idempotent
  }
}
```

Hai lớp chống trùng: `jobId` ở BullMQ (chặn ở tầng queue) và unique constraint ở DB (chặn ở tầng cuối). Belt and suspenders — với tiền thì nên vậy.

### Xử lý một kỳ

```
1. INSERT subscription_cycles (unique) → nếu conflict thì thoát
2. Kiểm tra tồn kho
   ├─ đủ    → tiếp
   └─ không → hoãn 24h, gửi email "kỳ này chậm vì đang đợi lô rang mới"
              (không fail, không thu tiền — đây là lỗi của shop, không của khách)
3. Kiểm tra variant còn active
   └─ không → chuyển sang variant thay thế nếu có mapping, hoặc pause sub + email
4. Tạo order (dùng lại toàn bộ code Phase 3: reserve → pricing → insert)
   với discount_percent của subscription
5. Charge off-session:
   stripe.paymentIntents.create({
     amount, customer, payment_method: sub.paymentMethodRef,
     off_session: true, confirm: true,
     idempotencyKey: `sub_${sub.id}_cycle_${n}`,     ← ★
   })
6a. THÀNH CÔNG
    - cycle.status = 'succeeded', order_id
    - sub.current_cycle++, next_billing_at = nextBillingDate(...)
    - sub.status = 'active', failed_attempts = 0
    - email xác nhận
6b. THẤT BẠI
    - cycle.status = 'failed', attempt_count++
    - sub.status = 'past_due', failed_attempts++
    - nhả reservation của order
    - order.status = 'payment_failed'
    - vào quy trình dunning ↓
```

Bước 2 quan trọng về mặt nghiệp vụ: cà phê rang theo lô, có lúc lô chưa xong. Thu tiền rồi không có hàng giao là tệ hơn việc chậm một tuần. Đây là loại quyết định mà chỉ có khi bạn suy nghĩ về domain thật.

### Dunning — quy trình đòi nợ

```
Lần 1 thất bại  →  email "cập nhật thẻ", thử lại sau 3 ngày
Lần 2 thất bại  →  email nhắc lại,        thử lại sau 5 ngày
Lần 3 thất bại  →  email cuối,            thử lại sau 7 ngày
Lần 4 thất bại  →  status = 'cancelled', email "đã hủy đăng ký"
```

```ts
const DUNNING_SCHEDULE_DAYS = [3, 5, 7];   // sau đó hủy

function nextRetryAt(attempts: number, now: Date): Date | null {
  const days = DUNNING_SCHEDULE_DAYS[attempts - 1];
  return days ? addDays(now, days) : null;   // null = hủy
}
```

Email dunning phải có link `/account/subscriptions/[id]/payment` để khách cập nhật thẻ trong 2 click. Khi khách cập nhật thẻ thành công → **thử charge lại ngay**, không đợi lịch retry.

Phân biệt loại lỗi (chi tiết nhỏ nhưng đúng):
- `card_declined`, `insufficient_funds` → dunning bình thường
- `expired_card` → email khác, nhấn mạnh cần thẻ mới
- `authentication_required` (3DS) → cần khách vào thao tác, gửi link confirm ngay

### Test — tua thời gian

```ts
it('subscription chạy qua 3 kỳ liên tiếp', async () => {
  const clock = new FakeClock(new Date('2026-07-24T00:00:00Z'));
  const sub = await createSubscription({ intervalUnit: 'month', anchorDay: 24 });

  for (const expected of ['2026-08-24', '2026-09-24', '2026-10-24']) {
    clock.setTo(new Date(`${expected}T01:00:00Z`));
    await runJob('process-due-subscriptions');
    await drainQueue();
    const cycles = await getCycles(sub.id);
    expect(cycles.at(-1)).toMatchObject({ status: 'succeeded' });
  }
  expect(await getOrderCount(sub.userId)).toBe(4);  // 1 kỳ đầu + 3 kỳ
});

it('cron chạy 2 lần đồng thời chỉ tạo 1 đơn', async () => {
  const sub = await createDueSubscription();
  await Promise.all([
    runJob('process-due-subscriptions'),
    runJob('process-due-subscriptions'),
  ]);
  await drainQueue();
  expect(await getCycles(sub.id)).toHaveLength(1);   // ★
  expect(await getOrderCount(sub.userId)).toBe(1);
});

it('dunning đủ 3 lần rồi hủy', async () => {
  const sub = await createSubscriptionWithFailingCard();
  const clock = getFakeClock();

  await runCycle();  expect(await status(sub)).toBe('past_due');
  clock.advance(days(3)); await runCycle();
  clock.advance(days(5)); await runCycle();
  clock.advance(days(7)); await runCycle();

  expect(await status(sub)).toBe('cancelled');
  expect(await countEmails(sub.userId, 'dunning')).toBe(3);
  expect(await countEmails(sub.userId, 'subscription_cancelled')).toBe(1);
});

it('hết hàng thì hoãn chứ không thu tiền', async () => {
  const sub = await createDueSubscription();
  await depleteAllBatches(sub.items[0].variantId);
  await runCycle();
  expect(await getCharges(sub.userId)).toHaveLength(0);   // ★ không thu tiền
  expect(await nextBillingAt(sub)).toBeAfter(clock.now());
});
```

### Admin: quản lý subscription

- Danh sách sub với filter theo status, MRR đóng góp
- Chi tiết: lịch sử cycle, event timeline, thử charge lại thủ công
- Dashboard bổ sung: MRR, số sub active, churn rate tháng, retention cohort đơn giản

---

## 4. Tuần 3 — Polish

Chọn theo thứ tự ưu tiên này, làm được đến đâu thì dừng:

### Ưu tiên cao

**Full-text search**
```sql
ALTER TABLE products ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', name), 'A') ||
    setweight(to_tsvector('simple', coalesce(origin,'')), 'B') ||
    setweight(to_tsvector('simple', array_to_string(tasting_notes, ' ')), 'B') ||
    setweight(to_tsvector('simple', coalesce(description,'')), 'D')
  ) STORED;
CREATE INDEX ON products USING gin (search_vector);
-- Thêm pg_trgm cho typo tolerance: tìm "cau dat" ra "Cầu Đất"
CREATE EXTENSION pg_trgm;
CREATE INDEX ON products USING gin (name gin_trgm_ops);
```
Frontend: command palette (`Cmd+K`) với debounce 250ms, hiện ảnh + giá trong kết quả, highlight từ khớp. Tiếng Việt cần bỏ dấu để search — dùng `unaccent` extension.

**Review sản phẩm**
Chỉ khách đã mua mới review được (verify qua `order_items`). Có kiểm duyệt: `pending` → admin approve. Rating 1–5, ảnh tùy chọn. Hiển thị phân bố rating trên PDP. JSON-LD `AggregateRating` → hiện sao trong Google.

**Accessibility & responsive audit**
- Keyboard navigation toàn bộ luồng mua hàng, không cần chuột
- Focus visible, focus trap trong dialog
- ARIA label cho variant picker, live region cho cart badge
- Test với VoiceOver/NVDA một lần thật
- Kiểm tra ở 360px (điện thoại nhỏ)
- Contrast ≥ 4.5:1

### Ưu tiên trung bình

- **Back-in-stock notification**: đăng ký nhận email khi lô mới về (đã ghi backlog từ Phase 1)
- **Abandoned cart email**: sau 24h, có link phục hồi giỏ
- **Rate limiting**: `@nestjs/throttler` cho auth, cart, lookup order
- **Security headers**: CSP, HSTS, `X-Frame-Options` qua Caddy hoặc Next middleware
- **Loading & error state**: kiểm tra lại từng trang, không còn spinner giữa màn hình trắng
- **Empty state có ý**: "Chưa có đơn nào — xem cà phê đang có" kèm CTA

### Ưu tiên thấp (chỉ nếu còn thời gian)

- Dark mode
- Blog/tin tức về lô rang
- Wishlist
- Gift subscription

---

## 5. Chốt dự án — chuyển thành portfolio

Đây là 8 giờ có ROI cao nhất của cả dự án. Đừng bỏ.

### README

```markdown
# Rang Xay — Specialty Coffee E-commerce

[Live demo](...) · [Tài khoản demo](...) · [Video 3 phút](...)

Nền tảng thương mại điện tử cho roastery cà phê đặc sản: tồn kho theo lô rang,
đăng ký nhận hàng định kỳ, quản trị vận hành đầy đủ.

## Vấn đề kỹ thuật đã giải quyết

**Chống oversell với concurrency thật** — Reservation có TTL + pessimistic lock
theo thứ tự cố định. Có test: 20 request đồng thời tranh 5 đơn vị cuối →
chính xác 5 đơn thành công. [Chi tiết →](docs/adr/0003-...)

**Webhook thanh toán idempotent và không phụ thuộc thứ tự** — Unique constraint
trên provider event id + lock order row + handler chịu được webhook trùng lặp
và đến sai thứ tự. Xử lý cả case "thanh toán về sau khi đơn đã hết hạn".

**Tính tiền không lệch một đồng** — Số nguyên VND toàn bộ, phân bổ chiết khấu
bằng largest-remainder, invariant được bảo vệ bởi CHECK constraint ở DB và
property-based test.

**Recurring billing với dunning** — Cron idempotent qua unique constraint,
lịch retry 3/5/7 ngày, tua thời gian được trong test bằng injectable Clock.

## Kiến trúc
[diagram]

## Tech stack
...

## Chạy local
```bash
git clone ... && pnpm i && docker compose up -d && pnpm db:migrate && pnpm db:seed && pnpm dev
```

## Test
```bash
pnpm test        # 340 unit test, 2.1s
pnpm test:int    # 68 integration test với Postgres thật
pnpm test:e2e    # 12 luồng Playwright
```
```

Phần "Vấn đề kỹ thuật đã giải quyết" quan trọng hơn phần tech stack. Ai cũng liệt kê được "Next.js, PostgreSQL, Redis". Rất ít người viết được "có test chứng minh không oversell".

### Video demo 3 phút

Kịch bản:
```
0:00  Trang chủ, PLP, filter, PDP với ngày rang       (30s)
0:30  Mua hàng: chọn variant → giỏ → checkout → thẻ test → xác nhận  (60s)
1:30  Admin: đơn mới → timeline → tạo phiếu gửi → refund một phần    (45s)
2:15  Subscription: quản lý, bỏ qua kỳ, admin xem MRR                (30s)
2:45  Terminal: chạy test concurrency, thấy 5/20 pass đúng như thiết kế (15s)
```

Cảnh cuối là cảnh đáng giá nhất. Người phỏng vấn thấy test đồng thời chạy xanh sẽ biết bạn không chỉ làm cho chạy.

### ADR — tối thiểu 8 file

```
0001  Monorepo + tách API riêng khỏi Next.js
0002  Drizzle thay vì Prisma
0003  Reservation có TTL thay vì trừ tồn kho trực tiếp
0004  Pessimistic lock (và vì sao không dùng optimistic / serializable)
0005  Webhook là nguồn sự thật, không phải client callback
0006  Merge cart dùng MAX thay vì SUM
0007  Snapshot dữ liệu vào order thay vì FK
0008  Giới hạn anchor_day ở 1–28 thay vì xử lý mọi edge case ngày cuối tháng
```

### Bài viết kỹ thuật

Viết 1–2 bài, đăng blog cá nhân hoặc dev.to. Đề xuất chủ đề:

1. *"Chống oversell trong e-commerce: 3 cách và cách tôi chọn"* — có code, có test, có benchmark
2. *"Webhook idempotency: những case tôi không nghĩ tới cho đến khi gặp"*
3. *"Từ DevOps sang Full-stack: những gì tôi tưởng mình biết"* — bài này có thể lan xa nhất

Một bài viết tốt về một vấn đề khó có giá trị hơn 3 dự án CRUD.

---

## Definition of Done — Phase 5

- [ ] Subscription đăng ký được từ PDP
- [ ] Chạy qua ≥ 2 kỳ thật (rút ngắn interval để test trên production)
- [ ] Skip / pause / đổi sản phẩm / đổi ngày / hủy — đủ 5 hành động
- [ ] Cron chạy 2 lần đồng thời → 1 đơn (có test)
- [ ] Dunning 3 lần rồi hủy (có test tua thời gian)
- [ ] Hết hàng → hoãn, không thu tiền (có test)
- [ ] Cập nhật thẻ → charge lại ngay, không đợi lịch retry
- [ ] `nextBillingDate` có test cho tháng 2 và năm nhuận
- [ ] Không còn `new Date()` trong logic nghiệp vụ (đều qua Clock)
- [ ] Full-text search có typo tolerance và bỏ dấu tiếng Việt
- [ ] Review chỉ khách đã mua, có kiểm duyệt
- [ ] Lighthouse mobile ≥ 90 Performance, 100 SEO, ≥ 95 A11y trên PLP + PDP
- [ ] Luồng mua hàng hoàn thành được chỉ bằng bàn phím
- [ ] Rate limiting trên auth, cart, order lookup
- [ ] Security headers đầy đủ

## Definition of Done — Toàn dự án

- [ ] URL public, ai cũng mua được bằng thẻ test
- [ ] Admin vận hành trọn vòng đời đơn hàng, không cần psql
- [ ] Test suite trong CI < 5 phút, coverage ≥ 80% ở `order`, `inventory`, `lib/money`
- [ ] 6 test bắt buộc ở `01-ARCHITECTURE.md` mục 8 đều xanh
- [ ] README có kiến trúc, screenshot, demo video, 1 lệnh chạy local
- [ ] ≥ 8 ADR
- [ ] ≥ 1 bài viết kỹ thuật đã đăng
- [ ] Video demo 3 phút
- [ ] Thời gian dành cho infra ≤ 15% (tự kiểm tra lại)

---

## Sau khi xong thì làm gì

Ba hướng, chọn theo mục tiêu:

**Nếu muốn nhắm vị trí full-stack ở startup** — dừng ở đây, dành 2 tuần viết bài + polish README + apply. Dự án đã đủ.

**Nếu muốn đi sâu về kỹ thuật** — thêm một trong: chuyển sang event sourcing cho order, thêm read model tách biệt (CQRS), hoặc làm multi-tenant thật (nhiều roastery trên một hệ thống, row-level security).

**Nếu muốn nhắm platform/infra engineer với kỹ năng app** — bây giờ mới là lúc được phép quay lại làm hạ tầng nghiêm túc: load test bằng k6, tìm bottleneck thật, thêm read replica, tracing OpenTelemetry qua cả webhook và job. Lần này bạn tối ưu một hệ thống **có nghiệp vụ thật**, và đó là điều khiến nó khác hẳn việc dựng infra cho một app rỗng.
