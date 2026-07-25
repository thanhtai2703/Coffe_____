# Kiến trúc & Convention

> Đọc file này **một lần trước Phase 0** và tuân theo suốt dự án.
> Đây là những quyết định làm một lần để không phải suy nghĩ lại mỗi ngày.

---

## 1. Cấu trúc backend (NestJS)

```
apps/api/src/
├── main.ts                 entrypoint HTTP
├── worker.ts               entrypoint worker (không mở HTTP port)
├── common/
│   ├── filters/            exception → error envelope
│   ├── interceptors/        logging, request-id
│   ├── guards/              auth, roles
│   └── decorators/          @CurrentUser, @Idempotent
├── lib/
│   ├── money.ts            ★ pure, test 100%
│   ├── result.ts           Result<T, E> cho domain error
│   └── clock.ts            injectable, để test được thời gian
├── db/
│   ├── schema/             Drizzle schema, 1 file/aggregate
│   ├── migrations/
│   └── seed/
└── modules/
    ├── catalog/
    │   ├── catalog.controller.ts    HTTP, chỉ validate + gọi service
    │   ├── catalog.service.ts       ★ business logic ở đây
    │   ├── catalog.repository.ts    query, chỉ chỗ này biết Drizzle
    │   └── dto/
    ├── cart/
    ├── inventory/
    ├── order/
    ├── payment/
    ├── subscription/
    └── admin/
```

### Ba quy tắc phân tầng

1. **Controller không chứa business logic.** Chỉ: validate DTO → gọi service → map response.
2. **Chỉ Repository biết đến Drizzle.** Service nhận/trả domain object. Đổi ORM chỉ sửa 1 tầng.
3. **Logic thuần đặt trong `lib/`, không phụ thuộc Nest.** Tính tiền, tính chia, state transition — pure function, test không cần DB.

> Quy tắc 3 là quy tắc quan trọng nhất trong dự án này. Mọi thứ khó (tiền, tồn kho, state machine) phải test được trong 1ms.

---

## 2. API contract

### Convention

- Prefix version: `/v1/...`
- Resource dạng số nhiều, kebab-case: `/v1/product-variants`
- Query param snake_case: `?roast_level=medium&page_size=24`
- Body & response JSON camelCase
- Tất cả timestamp là ISO 8601 UTC: `2026-07-24T03:12:00.000Z`
- Tiền: số nguyên VND, tên field kèm đơn vị → `priceVnd: 350000`

### Response envelope

Thành công — trả trực tiếp resource, không bọc `{ data: ... }` với single resource:

```json
{ "id": "prd_01H...", "name": "Cầu Đất Honey", "priceVnd": 350000 }
```

Danh sách — bọc để có chỗ chứa pagination:

```json
{
  "items": [ ... ],
  "pageInfo": { "nextCursor": "eyJpZCI6...", "hasNextPage": true }
}
```

Lỗi — **một format duy nhất, không đổi trong cả dự án:**

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Lô hàng chỉ còn 2 đơn vị",
    "details": { "variantId": "var_01H...", "available": 2, "requested": 5 },
    "requestId": "req_01H..."
  }
}
```

**Error code là hằng số, dùng chung FE/BE** (đặt trong `packages/contracts`). Frontend switch trên `code`, không parse `message`. `message` là để người đọc, có thể đổi bất cứ lúc nào.

```ts
// packages/contracts/src/errors.ts
export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  RESERVATION_EXPIRED: 'RESERVATION_EXPIRED',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  COUPON_INVALID: 'COUPON_INVALID',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
} as const;
```

### HTTP status dùng đúng

| Status | Khi nào |
|---|---|
| 200 | GET, PATCH thành công |
| 201 | POST tạo mới, kèm header `Location` |
| 204 | DELETE thành công |
| 400 | Body/param sai format (Zod fail) |
| 401 | Chưa auth |
| 403 | Có auth nhưng không đủ quyền |
| 404 | Không tồn tại, **hoặc tồn tại nhưng không thuộc về bạn** |
| 409 | Xung đột state: hết hàng, sai state transition, coupon hết lượt |
| 422 | Body đúng format nhưng vi phạm rule nghiệp vụ |
| 429 | Rate limit |

> 404 cho resource không thuộc về mình (thay vì 403) để không leak thông tin về sự tồn tại của resource.

---

## 3. Idempotency

Áp dụng cho: `POST /v1/orders`, `POST /v1/payments/*`, `POST /v1/refunds`.

```
Client gửi header: Idempotency-Key: <uuid v4>
```

Bảng lưu:

```sql
CREATE TABLE idempotency_keys (
  key            text PRIMARY KEY,
  user_id        text,
  endpoint       text NOT NULL,
  request_hash   text NOT NULL,       -- sha256 của body
  status         text NOT NULL,       -- in_progress | completed
  response_code  int,
  response_body  jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL
);
```

Luồng xử lý:

```
1. INSERT key với status=in_progress
   ├─ Insert thành công → chạy handler thật
   │    └─ xong → UPDATE status=completed + lưu response
   └─ Unique violation (key đã tồn tại) → đọc row cũ
        ├─ status=completed + request_hash khớp → trả lại response cũ nguyên văn
        ├─ status=completed + request_hash KHÁC → 422 IDEMPOTENCY_KEY_REUSED
        └─ status=in_progress → 409, client retry sau
```

Điểm dễ sai: nếu handler crash giữa đường, key mắc ở `in_progress` mãi. Xử lý bằng TTL — coi `in_progress` cũ hơn 60s là chết, cho phép ghi đè.

---

## 4. Xử lý tiền — `lib/money.ts`

Quy tắc bất di bất dịch:

```ts
// ✅ Đúng
type Vnd = number & { readonly __brand: 'Vnd' }; // luôn integer

// ❌ Sai — không bao giờ làm
const total = price * 0.9;        // float
const total = 350000 / 3;         // 116666.66...
```

Hàm cốt lõi — chia tiền không mất đồng nào:

```ts
/**
 * Chia `total` theo tỉ lệ `weights`, đảm bảo sum(result) === total tuyệt đối.
 * Phần dư từ làm tròn được phân phối cho các phần có phân số lớn nhất
 * (largest remainder method).
 */
export function allocate(total: Vnd, weights: number[]): Vnd[] {
  const sumW = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map(w => (total * w) / sumW);
  const floored = raw.map(Math.floor);
  let remainder = total - floored.reduce((a, b) => a + b, 0);

  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);

  const result = [...floored];
  for (let k = 0; remainder > 0; k++, remainder--) {
    result[order[k % order.length].i] += 1;
  }
  return result as Vnd[];
}
```

Test bắt buộc có (viết trước khi có UI):

```
allocate(100_000, [1,1,1])        → [33334, 33333, 33333]  sum = 100000 ✓
allocate(1, [1,1,1])              → [1, 0, 0]              sum = 1 ✓
allocate(0, [1,1])                → [0, 0]
allocate(999_999, [7,3])          → sum = 999999 ✓
property test: ∀ total, weights → sum(allocate(total, weights)) === total
```

Dùng `fast-check` cho property-based test ở đây. Đây là chỗ duy nhất trong dự án bắt buộc phải có property test.

---

## 5. State machine

Không viết `if (order.status === 'x' && ...)` rải rác. Định nghĩa bảng chuyển trạng thái tập trung:

```ts
// lib/state-machine.ts
const ORDER_TRANSITIONS = {
  pending:    ['awaiting_payment', 'cancelled'],
  awaiting_payment: ['paid', 'payment_failed', 'cancelled', 'expired'],
  payment_failed:   ['awaiting_payment', 'cancelled'],
  paid:       ['processing', 'refunded'],
  processing: ['shipped', 'partially_refunded', 'refunded'],
  shipped:    ['delivered', 'partially_refunded'],
  delivered:  ['partially_refunded', 'refunded'],
  cancelled:  [],
  expired:    [],
  refunded:   [],
  partially_refunded: ['refunded'],
} as const satisfies Record<OrderStatus, readonly OrderStatus[]>;

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!ORDER_TRANSITIONS[from].includes(to)) {
    throw new DomainError(ErrorCode.INVALID_STATE_TRANSITION, { from, to });
  }
}
```

Mọi lần đổi trạng thái đi qua đúng một hàm, hàm đó vừa `assertTransition` vừa insert `OrderEvent`. Không có đường nào khác để đổi status.

---

## 6. Frontend

### Phân chia rendering

| Route | Chiến lược | Lý do |
|---|---|---|
| `/` | ISR, revalidate 300s | SEO, ít đổi |
| `/collections/[slug]` | ISR + filter qua URL searchParams | SEO. Filter đổi URL → shareable |
| `/products/[slug]` | ISR + tag-based revalidate khi admin sửa | SEO là ưu tiên số 1 |
| `/cart`, `/checkout` | Client, TanStack Query | Dynamic, không cần SEO |
| `/account/*` | Client, có auth | |
| `/admin/*` | Client hoàn toàn | App-like, không SEO |

### Quy tắc

- `searchParams` là source of truth cho filter/sort/pagination. Không giữ state filter trong `useState` — mất khi refresh, không share được link.
- Mọi mutation dùng TanStack Query, invalidate key liên quan. Cart mutation dùng optimistic update.
- Query key có cấu trúc: `['cart']`, `['products', { filters }]`, `['order', orderId]`.
- Form: React Hook Form + `zodResolver`, dùng **cùng schema** với backend từ `packages/contracts`.
- Không tự viết component cơ bản. `npx shadcn add button dialog form table`.

### Cấu trúc web

```
apps/web/src/
├── app/
│   ├── (shop)/            layout có header/footer khách hàng
│   ├── (auth)/
│   └── admin/             layout riêng, sidebar
├── components/
│   ├── ui/                shadcn — không sửa tay
│   └── features/          component có business logic
├── lib/
│   ├── api-client.ts      fetch wrapper: auth header, error envelope → Error
│   └── query-keys.ts
└── hooks/
```

---

## 7. Auth

- Access token JWT 15 phút, trong memory (không localStorage).
- Refresh token opaque, random 32 byte, **httpOnly + secure + sameSite=lax cookie**, hash lưu DB, có rotation (mỗi lần refresh cấp token mới, revoke token cũ; nếu token cũ được dùng lại → nghi ngờ trộm → revoke cả family).
- Guest cart: cookie `cart_token` (httpOnly, 30 ngày), trỏ tới `carts.guest_token`.
- Role: `customer` | `staff` | `owner`. Guard ở controller bằng `@Roles('staff')`.

Không dùng NextAuth cho dự án này — bạn cần hiểu token lifecycle bằng tay ít nhất một lần.

---

## 8. Chiến lược test

```
        ▲  E2E (Playwright) — 3 luồng
       ╱ ╲  guest mua hàng · login+merge cart · admin xử lý đơn
      ╱───╲
     ╱     ╲  Integration (Vitest + Testcontainers Postgres)
    ╱───────╲ repository, transaction, concurrency, webhook
   ╱         ╲
  ╱───────────╲ Unit (Vitest, pure) — nhiều nhất, nhanh nhất
                money, allocate, state machine, coupon rule, cart merge
```

| Loại | Chạy khi | Thời gian tối đa |
|---|---|---|
| Unit | mỗi lần save (watch mode) | < 2s |
| Integration | pre-push + CI | < 90s |
| E2E | CI trên PR | < 3 phút |

**Test bắt buộc phải có (Definition of Done của cả dự án):**

1. `allocate()` — property test, sum luôn đúng
2. Reservation đồng thời — 20 request song song mua 5 đơn vị cuối → đúng 5 thành công
3. Webhook trùng — gửi cùng event 3 lần → order chỉ chuyển `paid` một lần, không gửi 3 email
4. Webhook sai thứ tự — `payment.succeeded` đến trước khi client redirect về → order vẫn đúng
5. Cart merge — 6 case ở `04-PHASE-2-CART.md`
6. State machine — mọi transition bất hợp lệ đều throw

Không dùng mock cho DB ở integration test. Testcontainers dựng Postgres thật; mock repository sẽ khiến bạn tin sai vào code transaction của mình.

---

## 9. Observability tối thiểu

- Structured log JSON, mọi log có `requestId` (từ interceptor, propagate xuống service và job).
- Sentry cho FE + BE, có source map.
- `/health` (process sống) và `/ready` (DB + Redis connect được) — tách biệt.
- Log mọi domain event quan trọng ở level `info`: order created, payment received, reservation released.

Không cài Prometheus/Grafana. Xem `00-OVERVIEW.md` mục 8.

---

## 10. ADR — ghi lại quyết định

Mỗi khi có quyết định đánh đổi, viết file `docs/adr/NNNN-tieu-de.md`:

```markdown
# ADR 0003 — Dùng reservation có TTL thay vì trừ tồn kho trực tiếp

- Ngày: 2026-08-14
- Trạng thái: accepted

## Bối cảnh
Khách vào checkout nhưng chưa chắc thanh toán. Nếu trừ tồn kho ngay,
hàng bị giữ vô hạn khi khách bỏ giỏ.

## Phương án đã xét
1. Trừ ngay khi tạo order — đơn giản, nhưng hàng bị giữ mãi
2. Chỉ trừ khi payment thành công — có thể oversell trong lúc chờ
3. Reservation có TTL 15 phút + job nhả — chọn phương án này

## Quyết định
Phương án 3.

## Hệ quả
+ Không oversell, không giữ hàng vô hạn
− Cần Redis/BullMQ và job release; cần xử lý "reservation hết hạn
  đúng lúc webhook về" (giải: lock order row, kiểm tra lại trước khi confirm)
```

Đây là artifact có giá trị cao nhất khi phỏng vấn. 5 ADR tốt nói được nhiều về bạn hơn 5000 dòng code.
