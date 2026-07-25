# Phase 2 — Cart, Auth & Guest Session

| | |
|---|---|
| **Thời lượng** | 2 tuần (~28h) |
| **Mục tiêu** | Khách (kể cả chưa đăng nhập) chọn được hàng, và giỏ hàng không bao giờ mất |
| **Deliverable** | Guest cart hoạt động, merge khi login đúng cả 6 edge case, auth có refresh rotation |

---

## Vì sao phase này khó hơn nó trông

"Thêm vào giỏ" nghe như CRUD. Nhưng cart là chỗ giao nhau của:
- Người dùng chưa có identity (guest)
- Dữ liệu tham chiếu có thể đổi sau khi thêm vào giỏ (giá tăng, hàng hết, sản phẩm bị archive)
- Hai thiết bị cùng một tài khoản
- Việc merge giỏ guest vào giỏ user khi login

Hầu hết portfolio e-commerce bỏ qua toàn bộ những thứ này bằng cách bắt đăng nhập trước khi mua. Đừng làm vậy — chính đây là phần đáng để bạn học.

---

## 1. Data model

```sql
-- ============ AUTH ============
CREATE TABLE users (
  id             text PRIMARY KEY,             -- usr_<ulid>
  email          citext NOT NULL UNIQUE,
  password_hash  text,                         -- NULL nếu chỉ dùng magic link
  name           text NOT NULL DEFAULT '',
  phone          text,
  role           text NOT NULL DEFAULT 'customer',  -- customer|staff|owner
  email_verified_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,       -- sha256, KHÔNG lưu token gốc
  family_id   text NOT NULL,              -- để revoke cả chuỗi khi phát hiện reuse
  parent_id   text REFERENCES refresh_tokens,
  user_agent  text,
  ip          inet,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  used_at     timestamptz,                -- đã dùng để refresh → không được dùng lại
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON refresh_tokens (family_id);

CREATE TABLE addresses (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users ON DELETE CASCADE,
  recipient   text NOT NULL,
  phone       text NOT NULL,
  line1       text NOT NULL,
  ward        text NOT NULL,
  district    text NOT NULL,
  province    text NOT NULL,
  note        text,
  is_default  boolean NOT NULL DEFAULT false,
  deleted_at  timestamptz
);
-- chỉ 1 địa chỉ default mỗi user
CREATE UNIQUE INDEX ON addresses (user_id) WHERE is_default AND deleted_at IS NULL;

-- ============ CART ============
CREATE TABLE carts (
  id           text PRIMARY KEY,          -- crt_<ulid>
  user_id      text REFERENCES users ON DELETE CASCADE,
  guest_token  text UNIQUE,               -- random 32 byte, lưu trong httpOnly cookie
  status       text NOT NULL DEFAULT 'active',  -- active|merged|converted|abandoned
  merged_into  text REFERENCES carts,     -- audit trail khi merge
  currency     text NOT NULL DEFAULT 'VND',
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,      -- guest: 30 ngày, user: 90 ngày
  CHECK (user_id IS NOT NULL OR guest_token IS NOT NULL)
);
-- mỗi user chỉ có 1 giỏ active
CREATE UNIQUE INDEX ON carts (user_id) WHERE status = 'active' AND user_id IS NOT NULL;

CREATE TABLE cart_items (
  id             text PRIMARY KEY,
  cart_id        text NOT NULL REFERENCES carts ON DELETE CASCADE,
  variant_id     text NOT NULL REFERENCES variants,
  quantity       int NOT NULL CHECK (quantity > 0 AND quantity <= 99),
  -- ★ SNAPSHOT tại thời điểm thêm vào giỏ
  unit_price_vnd bigint NOT NULL,
  product_name   text NOT NULL,
  variant_label  text NOT NULL,           -- '500g · Phin'
  image_url      text,
  added_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, variant_id)            -- ★ 1 dòng/variant, đổi qty chứ không thêm dòng
);
```

### Hai quyết định cần hiểu rõ

**1. Vì sao snapshot giá vào `cart_items` mà vẫn phải so với giá hiện tại?**

Snapshot để: (a) hiển thị nhất quán, (b) phát hiện được giá đã đổi, (c) nếu variant bị xóa vẫn render được giỏ.

Nhưng **giá cuối cùng khi checkout là giá hiện tại**, không phải giá snapshot. Nếu không, khách để hàng trong giỏ 3 tháng rồi mua giá cũ. Vì vậy khi trả cart về client, backend so sánh và gắn cờ:

```ts
type CartItemResponse = {
  // ...
  unitPriceVnd: number;        // giá hiện tại (dùng để tính tổng)
  snapshotPriceVnd: number;    // giá lúc thêm
  priceChanged: boolean;
  availability: 'ok' | 'insufficient' | 'unavailable';
  maxQuantity: number;         // để UI giới hạn input
};
```

UI hiển thị: *"Giá đã thay đổi từ 320.000₫ → 350.000₫"* và bắt khách xác nhận. Đây là hành vi của mọi shop lớn.

**2. Vì sao `UNIQUE (cart_id, variant_id)`?**

Để "thêm cùng variant lần 2" là `UPDATE quantity = quantity + n` (dùng `ON CONFLICT DO UPDATE`), không phải thêm dòng mới. Tránh giỏ hàng có 3 dòng cùng một sản phẩm — lỗi kinh điển.

```sql
INSERT INTO cart_items (...) VALUES (...)
ON CONFLICT (cart_id, variant_id)
DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, 99),
              added_at = now();
```

---

## 2. Merge cart — trái tim của phase này

Tình huống: khách chưa login, thêm 3 món vào giỏ, rồi bấm đăng nhập. Tài khoản của họ đã có giỏ cũ từ tuần trước với 2 món. Bây giờ làm gì?

### Bảng quyết định

| # | Tình huống | Xử lý | Thông báo cho khách |
|---|---|---|---|
| 1 | Guest cart rỗng | Dùng luôn user cart | Không |
| 2 | User chưa có cart active | Gán `user_id` cho guest cart, xóa `guest_token` | Không |
| 3 | Variant có ở cả 2 giỏ | **Lấy MAX(qty), không cộng dồn** | "Đã gộp giỏ hàng" |
| 4 | Variant chỉ có ở guest cart | Chuyển sang user cart | Không |
| 5 | Variant giờ đã hết hàng | Giữ trong giỏ, cờ `unavailable`, không cho checkout | "1 sản phẩm đã hết hàng" |
| 6 | Variant giờ đã bị archive/xóa | **Loại khỏi giỏ**, báo rõ tên | "Đã bỏ X vì không còn bán" |
| 7 | Tổng qty sau merge > tồn kho | Cắt xuống `available`, cờ `insufficient` | "Đã điều chỉnh số lượng còn 3" |
| 8 | Giá đã đổi | Giữ, cờ `priceChanged` | Hiện diff, cần xác nhận |

### Vì sao case 3 lấy MAX chứ không cộng?

Đây là câu hỏi phỏng vấn tốt, và câu trả lời là về **ý định của người dùng**.

Khách thêm 2 gói ở máy tính công ty, rồi ở nhà mở lại thêm 2 gói nữa — họ *muốn 2 gói*, họ chỉ đang thêm lại vì tưởng giỏ trống. Cộng dồn thành 4 là hiểu sai ý định, và khách rất dễ mua nhiều hơn dự định mà không nhận ra.

Shopify và Stripe cùng chọn MAX cho case này. Ghi lý do vào ADR.

### Implementation

```ts
// modules/cart/cart-merge.ts — PURE FUNCTION, không đụng DB
export type MergeInput = {
  guestItems: CartItemSnapshot[];
  userItems: CartItemSnapshot[];
  variantState: Map<string, { exists: boolean; active: boolean; available: number; priceVnd: number }>;
};

export type MergeResult = {
  items: CartItemSnapshot[];
  removed: { variantId: string; label: string; reason: 'unavailable' | 'archived' }[];
  adjusted: { variantId: string; label: string; from: number; to: number }[];
  priceChanges: { variantId: string; label: string; from: number; to: number }[];
};

export function mergeCarts(input: MergeInput): MergeResult { /* ... */ }
```

**Tách thành pure function là điểm quan trọng nhất của phase này.** Bạn sẽ viết được 15 test case trong 30 phút, chạy trong 5ms. Nếu logic này nằm trong service có `db` injected, bạn sẽ viết 3 test rồi bỏ.

Service chỉ làm: đọc DB → gọi `mergeCarts` → ghi kết quả trong 1 transaction → set `guest_cart.status = 'merged'`, `merged_into = user_cart.id`.

---

## 3. API

```
POST   /v1/auth/register          { email, password, name }
POST   /v1/auth/login             { email, password } → set refresh cookie
POST   /v1/auth/refresh           (cookie) → access token mới + rotate refresh
POST   /v1/auth/logout            revoke refresh token
GET    /v1/auth/me
POST   /v1/auth/forgot-password
POST   /v1/auth/reset-password    { token, newPassword }

GET    /v1/cart                   tự tạo nếu chưa có (guest hoặc user)
POST   /v1/cart/items             { variantId, quantity }
PATCH  /v1/cart/items/:id         { quantity }  — qty=0 thì xóa
DELETE /v1/cart/items/:id
DELETE /v1/cart                   xóa hết
POST   /v1/cart/merge             gọi ngay sau login thành công

GET    /v1/addresses
POST   /v1/addresses
PATCH  /v1/addresses/:id
DELETE /v1/addresses/:id          soft delete (order cũ vẫn trỏ tới)
```

### Cart resolution middleware

Mọi request tới `/v1/cart*` đi qua một guard resolve cart:

```
Có access token?
├─ Có  → tìm cart WHERE user_id = ? AND status = 'active'
│        └─ Không có → tạo mới
└─ Không → đọc cookie cart_token
           ├─ Có + tìm thấy cart active → dùng
           └─ Không → tạo cart mới + Set-Cookie cart_token (httpOnly, 30d, sameSite=lax)
```

Điểm dễ sai: cookie phải `sameSite=lax` (không phải `strict`), nếu không thì khi khách quay lại từ trang thanh toán, cookie không được gửi và giỏ hàng "biến mất".

### Refresh token rotation

```
POST /v1/auth/refresh với token T
├─ T không tồn tại        → 401
├─ T.revoked_at != NULL   → 401
├─ T.used_at != NULL      → ★ REUSE DETECTED
│                            → revoke TOÀN BỘ family_id của T
│                            → 401, buộc login lại
└─ Hợp lệ → mark T.used_at = now()
            → tạo T' cùng family_id, parent_id = T.id
            → trả access token mới + Set-Cookie T'
```

Reuse detection là chi tiết nhỏ nhưng cho thấy bạn hiểu vấn đề. Viết test cho nó.

---

## 4. Frontend

### Trang & component

| Route/Component | Ghi chú |
|---|---|
| `/cart` | Trang giỏ hàng đầy đủ |
| `CartDrawer` | Sheet trượt từ phải, mở khi thêm hàng |
| `CartBadge` | Số lượng ở header, cập nhật tức thì |
| `/login`, `/register` | |
| `/account/addresses` | CRUD địa chỉ |

### Optimistic update — điểm khó frontend

Khách bấm "+" phải thấy số nhảy **ngay lập tức**, không chờ round-trip 200ms.

```ts
const updateQty = useMutation({
  mutationFn: (v: { itemId: string; quantity: number }) => api.updateCartItem(v),

  onMutate: async (v) => {
    await qc.cancelQueries({ queryKey: ['cart'] });
    const prev = qc.getQueryData<Cart>(['cart']);
    qc.setQueryData<Cart>(['cart'], (old) => applyQtyLocally(old, v));
    return { prev };   // context để rollback
  },

  onError: (err, v, ctx) => {
    qc.setQueryData(['cart'], ctx.prev);          // rollback
    if (err instanceof ApiError && err.code === 'INSUFFICIENT_STOCK') {
      toast.error(`Chỉ còn ${err.details.available} sản phẩm`);
    } else {
      toast.error('Không cập nhật được, thử lại');
    }
  },

  onSettled: () => qc.invalidateQueries({ queryKey: ['cart'] }),
});
```

Thêm hai chi tiết dễ bỏ qua:
1. **Debounce nút +/-**: khách bấm + 5 lần nhanh → gộp thành 1 request `quantity: 5`, không phải 5 request.
2. **Cancel request cũ**: nếu request trước chưa xong, `cancelQueries` + `AbortController` để tránh response cũ ghi đè state mới.

### Merge flow ở UI

```
Login thành công
  → POST /v1/cart/merge
  → nhận MergeResult
  → nếu có removed/adjusted/priceChanges → mở dialog:

    ┌──────────────────────────────────────┐
    │ Giỏ hàng đã được cập nhật            │
    ├──────────────────────────────────────┤
    │ ⚠ Cầu Đất 500g Phin                  │
    │   Giá đổi: 320.000₫ → 350.000₫       │
    │                                      │
    │ ⚠ Blend Sáng 250g                    │
    │   Đã giảm số lượng: 5 → 3 (còn 3)    │
    │                                      │
    │ ✕ Robusta 1kg — đã ngừng bán, đã bỏ  │
    ├──────────────────────────────────────┤
    │            [Xem giỏ hàng]  [Đã hiểu] │
    └──────────────────────────────────────┘
```

Không im lặng thay đổi giỏ của khách. Đây là nguyên tắc UX quan trọng: mọi thay đổi hệ thống tự thực hiện trên dữ liệu của người dùng đều phải được thông báo.

---

## 5. Test

**Unit — `mergeCarts()`, tối thiểu 15 case:**

```
1. guest rỗng, user có 2 item          → giữ nguyên user
2. user rỗng, guest có 2 item          → lấy guest
3. cả 2 rỗng                           → rỗng
4. trùng variant: guest 2, user 3      → 3  (MAX)
5. trùng variant: guest 5, user 1      → 5
6. variant archived                    → removed[reason=archived]
7. variant available=0                 → giữ, cờ unavailable
8. guest 5 + available 3               → adjusted 5→3
9. giá đổi                             → priceChanges có entry
10. giá đổi + qty vượt tồn             → cả priceChanges và adjusted
11. 3 item guest, 3 item user, 1 trùng → 5 item
12. qty merge vượt 99                  → cắt về 99
13. variant không tồn tại trong map    → removed
14. tất cả item đều bị loại            → giỏ rỗng, removed đủ 3 entry
15. idempotent: merge 2 lần cùng input → kết quả giống nhau
```

**Integration:**
- Cart resolution: request không cookie → tạo cart + set cookie; request lại với cookie đó → cùng cart
- Merge trong transaction: cố ý throw giữa merge → rollback hoàn toàn, cả 2 cart nguyên trạng
- Unique index chặn được user có 2 cart active
- `ON CONFLICT DO UPDATE` khi thêm cùng variant 2 lần → 1 dòng, qty cộng đúng
- Refresh token reuse → cả family bị revoke
- 5 request thêm hàng song song cùng cart → không tạo dòng trùng

**E2E:**
- Guest: thêm 2 món → refresh trang → giỏ còn nguyên → đóng browser mở lại → vẫn còn
- Guest có giỏ → login vào account đã có giỏ → thấy dialog merge → giỏ đúng như bảng quyết định
- Đổi qty bằng nút + → số đổi ngay (< 50ms) → reload → giá trị đã persist

---

## Definition of Done

- [ ] Guest thêm hàng được, không bị bắt đăng nhập
- [ ] Giỏ guest sống qua refresh và qua việc đóng browser (30 ngày)
- [ ] `mergeCarts` là pure function, ≥ 15 test, coverage 100%
- [ ] Merge hiển thị dialog rõ ràng, không thay đổi im lặng
- [ ] Optimistic update: bấm +/- phản hồi dưới 50ms, có rollback khi lỗi
- [ ] Debounce nút số lượng, không spam request
- [ ] Refresh token có rotation + reuse detection có test
- [ ] Access token không nằm trong localStorage
- [ ] Giá hiển thị là giá hiện tại, có cảnh báo khi khác snapshot
- [ ] Không thể có 2 dòng cùng variant trong 1 giỏ (test chứng minh)
- [ ] ADR: vì sao merge dùng MAX thay vì SUM

---

## Backlog

- Magic link login (bỏ hẳn password)
- OAuth Google
- Email "bạn còn hàng trong giỏ" sau 24h (abandoned cart)
- Lưu nhiều giỏ / wishlist
- Đồng bộ realtime giữa 2 tab đang mở
