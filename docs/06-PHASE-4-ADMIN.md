# Phase 4 — Admin Panel & Operations

| | |
|---|---|
| **Thời lượng** | 3 tuần (~40h) |
| **Mục tiêu** | Shop vận hành được thật, không cần chạm vào database |
| **Deliverable** | Trọn vòng: tạo lô rang → mở bán → xử lý đơn → gửi hàng → hoàn tiền một phần |

---

## Vì sao đừng bỏ phase này

Nhiều người làm portfolio e-commerce dừng sau khi checkout chạy được, vì "phần khách hàng đã xong". Đó là bỏ đi nửa giá trị.

Admin panel là nơi bạn viết **UI phức tạp nhất** của cả dự án: data table có server-side sort/filter/pagination, bulk action, form nhiều bước, drag-drop upload, rule builder có điều kiện lồng nhau. Đây chính xác là loại việc mà một full-stack dev làm hàng ngày ở công ty. Trang PDP đẹp không chứng minh được điều đó; một cái data table làm đúng thì có.

Ngoài ra: nếu không có admin panel, bạn phải vào psql để tạo sản phẩm — nghĩa là app của bạn chưa hoàn thành.

---

## 1. Data model bổ sung

```sql
-- ============ FULFILLMENT ============
CREATE TABLE fulfillments (
  id            text PRIMARY KEY,
  order_id      text NOT NULL REFERENCES orders,
  carrier       text NOT NULL,        -- ghn|vtp|self_delivery
  tracking_code text,
  tracking_url  text,
  status        text NOT NULL,        -- pending|shipped|delivered|returned
  shipped_at    timestamptz,
  delivered_at  timestamptz,
  created_by    text REFERENCES users,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fulfillment_items (
  fulfillment_id text NOT NULL REFERENCES fulfillments ON DELETE CASCADE,
  order_item_id  text NOT NULL REFERENCES order_items,
  quantity       int NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (fulfillment_id, order_item_id)
);

-- ============ AUDIT LOG ============
-- Bắt buộc có: ai đổi giá sản phẩm, ai hoàn tiền, ai xóa gì
CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  actor_id    text REFERENCES users,
  actor_email text NOT NULL,
  action      text NOT NULL,       -- product.update|order.refund|coupon.create
  entity_type text NOT NULL,
  entity_id   text NOT NULL,
  before      jsonb,
  after       jsonb,
  ip          inet,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX ON audit_logs (actor_id, created_at DESC);

-- ============ ADMIN NOTE ============
CREATE TABLE order_notes (
  id         text PRIMARY KEY,
  order_id   text NOT NULL REFERENCES orders ON DELETE CASCADE,
  author_id  text NOT NULL REFERENCES users,
  body       text NOT NULL,
  is_internal boolean NOT NULL DEFAULT true,  -- false = khách xem được
  created_at timestamptz NOT NULL DEFAULT now()
);
```

Audit log ghi bằng interceptor ở tầng service, không phải database trigger — vì bạn cần biết `actor_id` từ request context.

---

## 2. Cấu trúc admin

```
/admin
├── /                       Dashboard
├── /orders                 Data table + filter
│   └── /:number            Chi tiết: timeline, fulfill, refund, note
├── /products
│   ├── /new                Wizard tạo sản phẩm
│   └── /:id                Edit: thông tin, variant, ảnh, SEO
├── /batches                Quản lý lô rang
│   ├── /new                Tạo lô + phân bổ cho variant
│   └── /:id
├── /inventory              Bảng tồn kho tổng hợp (theo variant × batch)
├── /coupons
│   └── /new                Rule builder
├── /collections
├── /customers
│   └── /:id                Lịch sử mua, LTV
└── /settings               Shipping rule, email template, staff
```

Layout: sidebar cố định + breadcrumb. Client-side rendering hoàn toàn, không SSR (không cần SEO, và app-like thì mượt hơn).

---

## 3. Tuần 1 — Orders & Fulfillment

### Data table đơn hàng — làm đúng ngay lần đầu

Đây là component bạn sẽ tái dùng ở 6 trang khác. Đầu tư 2 ngày cho nó.

```
┌────────────────────────────────────────────────────────────────┐
│ [Tìm số đơn/email/SĐT]  [Trạng thái ▾] [Ngày ▾] [Xóa filter]  │
├────┬──────────────┬─────────────┬────────┬──────────┬─────────┤
│ ☐  │ Số đơn       │ Khách       │ Tổng   │ T.Toán   │ G.Hàng  │
├────┼──────────────┼─────────────┼────────┼──────────┼─────────┤
│ ☐  │ RX-2026-0123 │ linh@ex.com │ 700k   │ ● Đã TT  │ ○ Chờ   │
│ ☐  │ RX-2026-0122 │ nam@ex.com  │ 350k   │ ● Đã TT  │ ● Đã gửi│
├────┴──────────────┴─────────────┴────────┴──────────┴─────────┤
│ Đã chọn 2  [In phiếu] [Đánh dấu đã gửi] [Xuất CSV]            │
│                                    ← 1 2 3 →   20/trang ▾      │
└────────────────────────────────────────────────────────────────┘
```

Yêu cầu kỹ thuật:
- **Server-side toàn bộ**: sort, filter, pagination, search. Không tải hết về rồi filter ở client
- State trong URL: `/admin/orders?status=paid&sort=-created_at&page=2&q=linh`
- Search dùng Postgres full-text hoặc `ILIKE` với trigram index — không `LIKE '%x%'` không index
- Bulk action với `useMutation` + optimistic, có progress khi > 10 item
- Keyboard: `j/k` di chuyển, `Enter` mở, `x` chọn — chi tiết nhỏ nhưng người vận hành thật rất cần
- Empty state, error state, skeleton loading — cả 3 đều phải có

```ts
// TanStack Table + server-side
const { data } = useQuery({
  queryKey: ['admin', 'orders', filters],
  queryFn: () => api.admin.listOrders(filters),
  placeholderData: keepPreviousData,   // ★ không nhảy layout khi sang trang
});
```

### Trang chi tiết đơn

```
┌─────────────────────────────────┬──────────────────────┐
│ RX-2026-000123    ● Đã thanh toán│ Khách hàng          │
│ 24/07/2026 14:32                 │ Nguyễn Linh          │
├─────────────────────────────────┤ linh@example.com     │
│ SẢN PHẨM                        │ 0901234567           │
│ Cầu Đất Honey · 500g · Phin     │ 3 đơn · 1.2tr LTV    │
│   350.000 × 2      = 700.000    ├──────────────────────┤
│   Lô B2026-W30, rang 20/07      │ GIAO HÀNG            │
│   ↩ Đã hoàn 1                   │ 12 Nguyễn Huệ, P.Bến │
├─────────────────────────────────┤ Nghé, Q1, TP.HCM     │
│ Tạm tính        700.000         │ [Sửa địa chỉ]        │
│ Giảm (SUMMER10)  -70.000        ├──────────────────────┤
│ Vận chuyển        30.000        │ [Tạo phiếu gửi]      │
│ TỔNG            660.000         │ [Hoàn tiền]          │
│ Đã hoàn         -350.000        │ [Hủy đơn]            │
├─────────────────────────────────┴──────────────────────┤
│ TIMELINE                                               │
│ ● 14:32 Đơn được tạo                    hệ thống       │
│ ● 14:33 Thanh toán thành công (Visa •4242)  webhook    │
│ ● 15:10 Ghi chú nội bộ: khách nhắn giao sau 18h  tuan@ │
│ ● 15:12 Hoàn tiền 350.000₫ — thiếu hàng     tuan@      │
└────────────────────────────────────────────────────────┘
```

Timeline đọc trực tiếp từ `order_events` + `order_notes`, merge theo thời gian. Đây là lúc bạn thấy quyết định "append-only event" ở Phase 3 trả cổ tức.

### Refund một phần — logic cần cẩn thận

```
POST /v1/admin/orders/:id/refunds
{
  items: [{ orderItemId, quantity: 1 }],
  refundShipping: false,
  reason: 'Thiếu hàng trong lô',
  restock: true
}
```

Xử lý:

```
1. Validate: Σ refunded_qty + quantity ≤ order_item.quantity  cho từng dòng
2. Tính số tiền hoàn = Σ (line_total_vnd / quantity) × refund_qty
   ★ Dùng allocate() để chia line_total theo qty — không chia float
3. Validate: order.refunded_vnd + amount ≤ order.total_vnd
4. Gọi Stripe refund API (idempotency key = refund.id)
5. Trong transaction:
   - INSERT refunds
   - UPDATE order_items SET refunded_qty += n
   - UPDATE orders SET refunded_vnd += amount
   - status → 'partially_refunded' hoặc 'refunded' (nếu hoàn hết)
   - Nếu restock: reservation → 'released' (hàng quay lại tồn kho)
   - INSERT order_events
6. Queue email thông báo hoàn tiền
```

Điểm dễ sai: hoàn 1 trong 2 đơn vị của một dòng có `line_discount_vnd = 70.000` (số lẻ). `70000 / 2 = 35000` may mắn chia đều, nhưng `line_discount = 70001` thì không. Dùng `allocate(lineTotal, [1,1])` rồi lấy phần tương ứng.

### Bulk print phiếu gửi hàng

Chọn nhiều đơn → sinh PDF nhiều trang (một trang/đơn) để in. Dùng `@react-pdf/renderer` hoặc render HTML rồi Puppeteer. Đây là feature "nhỏ" nhưng là thứ shop thật dùng nhiều nhất.

---

## 4. Tuần 2 — Products, Batches, Inventory

### Wizard tạo sản phẩm

```
Bước 1  Thông tin cơ bản    tên, slug (auto từ tên, cho sửa), mô tả (markdown editor)
Bước 2  Thuộc tính cà phê   vùng trồng, chế biến, độ rang, giống, tasting notes (tag input)
Bước 3  Option & Variant    ★ phần khó nhất
Bước 4  Ảnh                 drag-drop nhiều file, sắp xếp, alt text
Bước 5  SEO                 title, description, preview snippet Google
```

**Bước 3 — Variant matrix builder:**

```
Option 1: [Khối lượng ▾]  Giá trị: [250g ×][500g ×][1kg ×] [+ thêm]
Option 2: [Độ xay ▾]      Giá trị: [Nguyên hạt ×][Phin ×] [+ thêm]
                                              [+ Thêm option]

Sinh ra 6 tổ hợp:
┌────┬─────────────────┬──────────────┬────────┬──────────┐
│ ☑  │ Tổ hợp          │ SKU          │ Giá    │ Nặng (g) │
├────┼─────────────────┼──────────────┼────────┼──────────┤
│ ☑  │ 250g · Nguyên   │ CD-250-NH    │ 190000 │ 250      │
│ ☑  │ 250g · Phin     │ CD-250-PH    │ 190000 │ 250      │
│ ☑  │ 500g · Nguyên   │ CD-500-NH    │ 350000 │ 500      │
│ ☑  │ 500g · Phin     │ CD-500-PH    │ 350000 │ 500      │
│ ☑  │ 1kg  · Nguyên   │ CD-1000-NH   │ 660000 │ 1000     │
│ ☐  │ 1kg  · Phin     │ —            │ —      │ —        │  ← bỏ chọn
└────┴─────────────────┴──────────────┴────────┴──────────┘
[Điền giá hàng loạt] [Sinh SKU tự động]
```

Yêu cầu:
- Bỏ chọn tổ hợp không bán → không tạo variant (khớp thiết kế Phase 1)
- Bulk edit: đặt giá cho tất cả, hoặc theo cột
- Auto-generate SKU theo pattern cấu hình được
- **Khi edit sản phẩm đã có đơn**: variant đã bán không được xóa, chỉ `is_active = false`. UI phải chặn và giải thích rõ, không im lặng lỗi
- Sửa giá → hiện cảnh báo "N giỏ hàng đang chứa variant này sẽ thấy giá mới"
- Lưu → gọi revalidate tag `product:<slug>` (cơ chế đã dựng ở Phase 1)

### Upload ảnh

- Presigned URL từ API, client upload trực tiếp lên R2/S3 (không qua server)
- Client-side resize trước upload nếu > 2000px
- Sinh blurhash để dùng làm placeholder
- Drag-drop sắp xếp thứ tự (`dnd-kit`)
- Validate: chỉ jpg/png/webp, tối đa 5MB, tối đa 8 ảnh/sản phẩm
- Progress bar cho từng file, retry được khi fail

### Quản lý lô rang

```
Tạo lô mới
├─ Sản phẩm:      [Cầu Đất Honey ▾]
├─ Mã lô:         B2026-W31-CAUDAT  (auto)
├─ Ngày rang:     [28/07/2026]   ← tương lai = pre-order
├─ Hạn dùng tốt:  [28/09/2026]   (auto +60 ngày, cho sửa)
├─ Ghi chú:       "Lô thử nghiệm honey 72h"
└─ Phân bổ:
     250g · Nguyên hạt   [40] gói
     250g · Phin         [30] gói
     500g · Nguyên hạt   [25] gói
     500g · Phin         [20] gói
     Tổng khối lượng: 32.5 kg
```

Nghiệp vụ cần có:
- Ngày rang tương lai → PDP hiện "Pre-order, rang ngày 28/07"
- Sửa `quantity` của allocation: **chỉ được tăng, hoặc giảm xuống không thấp hơn số đã bán/đang giữ**. Validate ở service, trả lỗi rõ ràng
- Đóng lô sớm (`status = 'depleted'`) → variant hết hàng nếu không còn lô khác
- Cảnh báo lô sắp hết `best_before`

### Bảng tồn kho tổng hợp

```
┌──────────────────┬───────────┬──────┬─────┬──────┬───────┐
│ Sản phẩm         │ Lô        │ Cấp  │ Giữ │ Đã   │ Còn   │
│                  │ (rang)    │      │     │ bán  │       │
├──────────────────┼───────────┼──────┼─────┼──────┼───────┤
│ Cầu Đất 500g Phin│ W30 (20/7)│  20  │  1  │  18  │   1 ⚠ │
│ Cầu Đất 500g Phin│ W31 (28/7)│  20  │  0  │   0  │  20 ◔ │
│ Blend Sáng 250g  │ W29 (13/7)│  30  │  0  │  30  │   0 ✕ │
└──────────────────┴───────────┴──────┴─────┴──────┴───────┘
◔ pre-order   ⚠ sắp hết   ✕ hết hàng
```

Đọc từ view `variant_availability`. Đây là lúc bạn xác nhận quyết định "tồn kho là view" ở Phase 1 đúng: không cần viết lại gì, chỉ query.

---

## 5. Tuần 3 — Coupon, Dashboard, Settings

### Coupon rule builder

Đây là UI phức tạp nhất phase này — form có điều kiện lồng nhau, các field hiện/ẩn theo lựa chọn:

```
Mã:            [SUMMER10]              [Sinh mã ngẫu nhiên]
Loại:          (•) Giảm %  ( ) Giảm tiền  ( ) Miễn phí ship

  ── nếu Giảm % ──
  Giá trị:      [10] %
  Giảm tối đa:  [100.000] ₫    (để trống = không giới hạn)

Điều kiện
  ☑ Đơn tối thiểu     [500.000] ₫
  ☑ Chỉ áp dụng cho   (•) Bộ sưu tập [Cà phê Espresso ▾]
                      ( ) Sản phẩm cụ thể
  ☐ Chỉ khách hàng mới

Giới hạn
  ☑ Tổng số lần dùng      [100]
  ☑ Mỗi khách được dùng   [1] lần

Thời gian
  Bắt đầu: [24/07/2026 00:00]
  Kết thúc: [31/08/2026 23:59]   ☐ Không có ngày kết thúc

┌─ Xem trước ────────────────────────────────────────┐
│ Giảm 10% (tối đa 100.000₫) cho đơn từ 500.000₫,    │
│ chỉ áp dụng sản phẩm trong "Cà phê Espresso".      │
│ Mỗi khách 1 lần, tổng 100 lần. Đến 31/08/2026.     │
└────────────────────────────────────────────────────┘
```

Kỹ thuật: Zod discriminated union theo `type`, React Hook Form với `watch()` để hiện/ẩn field. Preview text sinh từ một pure function `describeCoupon(coupon): string` — hàm này cũng dùng lại ở email marketing sau này, và test được dễ dàng.

Trang danh sách coupon hiện: đã dùng / giới hạn, tổng tiền đã giảm, tỉ lệ chuyển đổi.

### Dashboard

Chỉ 6 số + 2 chart. Đừng làm 20 widget.

```
┌───────────────┬───────────────┬───────────────┐
│ Doanh thu 30d │ Đơn hàng      │ AOV           │
│ 24.5tr ↑12%   │ 68 ↑8%        │ 360k ↑4%      │
├───────────────┼───────────────┼───────────────┤
│ Chờ xử lý     │ Sắp hết hàng  │ Tỉ lệ hủy     │
│ 5 đơn         │ 3 variant     │ 4.2%          │
└───────────────┴───────────────┴───────────────┘

Doanh thu theo ngày (30 ngày)          [line chart]
Top 5 sản phẩm bán chạy                [bar chart]
```

Kỹ thuật cần lưu ý:
- Query aggregate phải nhanh. `date_trunc('day', placed_at)` + index trên `orders (placed_at) WHERE status IN (...)`
- Chỉ tính đơn `paid` trở lên, **trừ đi `refunded_vnd`** — nếu không doanh thu sẽ bị thổi phồng
- Cache 5 phút trong Redis
- Recharts, responsive, có tooltip tiếng Việt, format tiền `1.2tr` / `350k`

### Settings & quyền

- **Shipping rule**: bậc theo subtotal (dưới 500k: 30k, từ 500k: miễn phí), phụ phí theo tỉnh
- **Staff management**: mời qua email, gán role, revoke
- **Phân quyền**:

| Hành động | staff | owner |
|---|---|---|
| Xem đơn, tạo phiếu gửi | ✓ | ✓ |
| Sửa sản phẩm, tạo lô | ✓ | ✓ |
| Hoàn tiền | ✗ | ✓ |
| Sửa giá | ✗ | ✓ |
| Quản lý staff, xem audit log | ✗ | ✓ |

Guard ở backend là bắt buộc. Ẩn nút ở frontend chỉ là UX, không phải bảo mật — viết test gọi API trực tiếp bằng token `staff` để chứng minh 403.

---

## 6. Test

**Unit:**
- Tính tiền hoàn một phần, gồm case discount lẻ không chia đều
- `describeCoupon()` cho mọi loại coupon
- Sinh SKU, sinh slug (trùng slug → thêm suffix)
- Shipping rule theo bậc, biên đúng ở mốc 500.000

**Integration:**
- Refund: hoàn 1/2 dòng → `refunded_qty` đúng, `refunded_vnd` đúng, status `partially_refunded`
- Refund quá số lượng → 422, không có thay đổi nào trong DB
- Refund toàn bộ → status `refunded`
- Restock sau refund → `available` tăng đúng
- Giảm allocation xuống dưới số đã bán → 422 với message rõ
- Xóa variant đã có đơn → bị chặn
- Staff gọi endpoint refund → 403
- Mọi mutation admin → có dòng trong `audit_logs` với `before`/`after` đúng

**E2E — luồng vận hành hoàn chỉnh (test giá trị nhất phase này):**

```
1. Login owner
2. Tạo sản phẩm mới với 4 variant
3. Upload 2 ảnh
4. Tạo lô rang, phân bổ 10 đơn vị cho mỗi variant
5. Publish sản phẩm
6. → Mở tab khách hàng (incognito context), thấy sản phẩm trên PLP
7. → Khách mua 2 đơn vị bằng thẻ test
8. Về admin: thấy đơn mới trong danh sách
9. Tạo phiếu gửi, nhập mã vận đơn
10. Kiểm tra email "đã gửi hàng" vào queue
11. Hoàn tiền 1 đơn vị, có restock
12. Kiểm tra: tồn kho tăng 1, timeline có đủ 4 event, audit log có 2 dòng
```

Test này dài, nhưng nó chứng minh cả hệ thống hoạt động cùng nhau. Đây là test bạn demo khi phỏng vấn.

---

## Definition of Done

- [ ] Toàn bộ vận hành làm được qua UI, **không cần mở psql lần nào**
- [ ] Data table: server-side sort/filter/search/pagination, state trong URL
- [ ] Bulk action hoạt động, có progress khi nhiều item
- [ ] Variant matrix builder: bỏ chọn tổ hợp, bulk edit giá, auto SKU
- [ ] Không thể xóa variant/sản phẩm đã có đơn (có test)
- [ ] Không thể giảm allocation dưới số đã bán (có test)
- [ ] Upload ảnh presigned, resize client, drag-drop sắp xếp, có blurhash
- [ ] Refund một phần đúng đến từng đồng, có test discount lẻ
- [ ] Restock sau refund hoạt động
- [ ] Sửa sản phẩm → PDP public cập nhật (revalidate tag)
- [ ] Coupon builder + preview text
- [ ] Dashboard: doanh thu đã trừ refund, cache 5 phút
- [ ] Phân quyền có test ở tầng API, không chỉ ẩn nút
- [ ] Audit log ghi mọi mutation quan trọng với before/after
- [ ] In phiếu gửi hàng PDF nhiều đơn
- [ ] E2E luồng vận hành 12 bước ở trên chạy xanh
- [ ] Admin responsive tối thiểu ở tablet (shop thật dùng iPad khi đóng hàng)

---

## Backlog

- Tích hợp API GHN thật để tạo vận đơn
- Thống kê theo lô rang: lô nào bán chạy nhất
- Export báo cáo Excel
- Trả lời review của khách
- Import sản phẩm từ CSV
- Realtime notification khi có đơn mới (SSE + âm thanh)
