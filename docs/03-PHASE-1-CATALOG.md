# Phase 1 — Catalog & Data Model

| | |
|---|---|
| **Thời lượng** | 3 tuần (~40h) |
| **Mục tiêu** | Khách xem được hàng. Và quan trọng hơn: **mô hình dữ liệu đúng** |
| **Deliverable** | PLP có filter/sort/pagination, PDP có variant picker + ngày rang, Lighthouse SEO 100 |

---

## Vì sao phase này quyết định cả dự án

Nếu mô hình product–variant sai ở đây, bạn sẽ phát hiện ra ở Phase 3 khi viết reservation, và phải viết lại cả order + cart. Đây là lý do phase này được cấp 3 tuần cho một thứ "chỉ là trang danh sách sản phẩm".

**Dành 2 ngày đầu chỉ để thiết kế schema và viết seed data khó.** Đừng code UI trong 2 ngày đó.

---

## 1. Data model

### Sơ đồ quan hệ

```
products
  └── product_options (Khối lượng, Độ xay)
         └── product_option_values (250g, 500g / Nguyên hạt, Phin, Espresso)

variants  (tổ hợp cụ thể: "500g · Phin")
  └── variant_option_values  (bảng nối variant ↔ option_value)

batches   (lô rang: ngày rang, tổng lượng)
  └── batch_allocations  (lô này cấp bao nhiêu đơn vị cho variant nào)
```

### DDL

```sql
-- ============ PRODUCT ============
CREATE TABLE products (
  id           text PRIMARY KEY,              -- prd_<ulid>
  slug         text NOT NULL UNIQUE,
  name         text NOT NULL,
  description  text NOT NULL DEFAULT '',      -- markdown
  status       text NOT NULL DEFAULT 'draft', -- draft|active|archived
  -- thuộc tính domain cà phê, dùng để filter
  origin       text,                           -- 'Cầu Đất, Lâm Đồng'
  process      text,                           -- washed|natural|honey
  roast_level  text,                           -- light|medium|medium_dark|dark
  variety      text,                           -- 'Typica', 'Robusta TR4'
  altitude_m   int,
  tasting_notes text[] NOT NULL DEFAULT '{}', -- ['chocolate','cam','hạnh nhân']
  -- SEO
  seo_title       text,
  seo_description text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz
);
CREATE INDEX ON products (status) WHERE status = 'active';
CREATE INDEX ON products USING gin (tasting_notes);

CREATE TABLE product_options (
  id          text PRIMARY KEY,
  product_id  text NOT NULL REFERENCES products ON DELETE CASCADE,
  name        text NOT NULL,      -- 'Khối lượng'
  position    int  NOT NULL,
  UNIQUE (product_id, name)
);

CREATE TABLE product_option_values (
  id        text PRIMARY KEY,
  option_id text NOT NULL REFERENCES product_options ON DELETE CASCADE,
  value     text NOT NULL,        -- '500g'
  position  int  NOT NULL,
  UNIQUE (option_id, value)
);

-- ============ VARIANT ============
CREATE TABLE variants (
  id            text PRIMARY KEY,             -- var_<ulid>
  product_id    text NOT NULL REFERENCES products ON DELETE CASCADE,
  sku           text NOT NULL UNIQUE,         -- CD-HN-500-PH
  price_vnd     bigint NOT NULL CHECK (price_vnd >= 0),
  compare_at_vnd bigint CHECK (compare_at_vnd IS NULL OR compare_at_vnd > price_vnd),
  weight_gram   int NOT NULL,                 -- để tính phí ship sau này
  position      int NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON variants (product_id) WHERE is_active;

CREATE TABLE variant_option_values (
  variant_id      text NOT NULL REFERENCES variants ON DELETE CASCADE,
  option_value_id text NOT NULL REFERENCES product_option_values ON DELETE CASCADE,
  PRIMARY KEY (variant_id, option_value_id)
);

-- ============ BATCH (tồn kho theo lô) ============
CREATE TABLE batches (
  id             text PRIMARY KEY,            -- bat_<ulid>
  code           text NOT NULL UNIQUE,        -- B2026-W31-CAUDAT
  product_id     text NOT NULL REFERENCES products,
  roast_date     date NOT NULL,               -- có thể là ngày tương lai (pre-order)
  best_before    date NOT NULL,
  status         text NOT NULL DEFAULT 'planned', -- planned|roasted|depleted|expired
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (best_before > roast_date)
);
CREATE INDEX ON batches (product_id, roast_date DESC);

CREATE TABLE batch_allocations (
  id          text PRIMARY KEY,
  batch_id    text NOT NULL REFERENCES batches ON DELETE CASCADE,
  variant_id  text NOT NULL REFERENCES variants,
  quantity    int NOT NULL CHECK (quantity >= 0),   -- ★ không bao giờ UPDATE giảm
  UNIQUE (batch_id, variant_id)
);
CREATE INDEX ON batch_allocations (variant_id);

-- ============ IMAGE ============
CREATE TABLE product_images (
  id          text PRIMARY KEY,
  product_id  text NOT NULL REFERENCES products ON DELETE CASCADE,
  variant_id  text REFERENCES variants ON DELETE SET NULL,  -- ảnh riêng cho variant
  url         text NOT NULL,
  alt         text NOT NULL DEFAULT '',
  width       int NOT NULL,
  height      int NOT NULL,
  blur_hash   text,
  position    int NOT NULL
);

-- ============ COLLECTION ============
CREATE TABLE collections (
  id          text PRIMARY KEY,
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  rule        jsonb,     -- NULL = manual, có giá trị = smart collection
  position    int NOT NULL DEFAULT 0
);

CREATE TABLE collection_products (
  collection_id text NOT NULL REFERENCES collections ON DELETE CASCADE,
  product_id    text NOT NULL REFERENCES products ON DELETE CASCADE,
  position      int NOT NULL,
  PRIMARY KEY (collection_id, product_id)
);
```

### Ba điểm dễ sai — đọc kỹ

**1. `batch_allocations.quantity` là bất biến.**
Đây là *tổng lượng đã cấp cho variant từ lô này*, không phải *số còn lại*. Số còn lại được **tính**:

```sql
CREATE VIEW variant_availability AS
SELECT
  ba.variant_id,
  ba.batch_id,
  ba.quantity                                     AS allocated,
  COALESCE(r.reserved, 0)                         AS reserved,
  COALESCE(s.sold, 0)                             AS sold,
  ba.quantity - COALESCE(r.reserved,0) - COALESCE(s.sold,0) AS available
FROM batch_allocations ba
LEFT JOIN (/* SUM inventory_reservations còn hiệu lực */) r USING (...)
LEFT JOIN (/* SUM order_items đã paid */) s USING (...);
```

Ở Phase 1 chưa có reservation và order, nên `available = allocated`. Nhưng **hãy tạo view ngay từ giờ** với 2 nhánh LEFT JOIN trả 0, để Phase 3 chỉ cần điền vào chỗ trống chứ không phải viết lại tầng đọc tồn kho.

**2. Không có cột `stock` trên `variants`.**
Cám dỗ lớn nhất của phase này là thêm `variants.stock_quantity` cho "nhanh". Đừng. Một khi có 2 nguồn sự thật về tồn kho, chúng sẽ lệch nhau, và bạn sẽ oversell. Nếu cần tốc độ, cache kết quả view vào Redis với TTL 30s, invalidate khi có order.

**3. Variant sinh từ tổ hợp option, nhưng không phải tổ hợp nào cũng tồn tại.**
Ví dụ thật: shop có 250g/500g/1kg × Nguyên hạt/Phin/Espresso = 9 tổ hợp, nhưng 1kg chỉ bán nguyên hạt → chỉ 7 variant. Vì vậy `variants` là bảng riêng, không phải view sinh tự động từ option. UI variant picker phải disable những tổ hợp không tồn tại.

### Seed data — phải đủ khó

Viết seed *trước* khi viết API. Yêu cầu tối thiểu:

```
Product A "Cầu Đất Honey"  — 7 variant (3 khối lượng × 3 độ xay, thiếu 2)
                            — 2 batch: 1 đã rang còn hàng, 1 pre-order tuần sau
Product B "Robusta Đắk Lắk" — 3 variant (chỉ có option Khối lượng)
Product C "Blend Sáng"      — 4 variant, 1 variant HẾT HÀNG (allocation = 0)
Product D                   — status = draft (không được xuất hiện ở FE)
Product E                   — archived
Product F                   — không có batch nào (chưa mở bán)
3 collection: 1 manual, 1 smart (roast_level=light), 1 rỗng
```

Nếu seed chỉ có 2 sản phẩm mỗi cái 1 variant, bạn sẽ không phát hiện bug nào cả.

---

## 2. API

```
GET  /v1/products
       ?collection=espresso&roast_level=medium,dark&process=washed
       &price_min=200000&price_max=500000
       &in_stock=true&sort=newest|price_asc|price_desc
       &cursor=<opaque>&page_size=24
     → { items: ProductCard[], pageInfo: { nextCursor, hasNextPage }, facets: {...} }

GET  /v1/products/:slug
     → ProductDetail { options[], variants[], images[], activeBatch, relatedProducts[] }

GET  /v1/variants/:id/availability
     → { available: number, batch: { roastDate, bestBefore }, status: 'in_stock'|'low'|'preorder'|'sold_out' }

GET  /v1/collections            → Collection[]
GET  /v1/collections/:slug      → Collection + products (paginated)
GET  /v1/facets?collection=...  → giá trị filter có sẵn kèm số lượng
```

### Cursor pagination — làm đúng ngay lần đầu

`OFFSET` sai khi dữ liệu thay đổi giữa các trang, và chậm khi offset lớn. Dùng keyset:

```ts
// Cursor = base64({ sortValue, id }) — id để tie-break, bắt buộc phải có
type Cursor = { v: string | number; id: string };

// sort=price_asc
const rows = await db
  .select()
  .from(variants)
  .where(
    cursor
      ? or(
          gt(variants.priceVnd, cursor.v),
          and(eq(variants.priceVnd, cursor.v), gt(variants.id, cursor.id)),
        )
      : undefined,
  )
  .orderBy(asc(variants.priceVnd), asc(variants.id))  // ★ luôn có id cuối
  .limit(pageSize + 1);   // lấy thêm 1 để biết hasNextPage
```

Index phải khớp thứ tự sort: `CREATE INDEX ON variants (price_vnd, id)`.

**Test bắt buộc:** phân trang qua 3 trang, thêm 1 sản phẩm mới vào giữa lúc đó → không có item nào bị lặp hoặc bị nhảy.

### Trạng thái tồn kho hiển thị cho khách

```ts
function stockStatus(available: number, roastDate: Date, now: Date) {
  if (roastDate > now)   return 'preorder';   // "Rang ngày 28/07, giao sau đó"
  if (available <= 0)    return 'sold_out';
  if (available <= 5)    return 'low';        // "Chỉ còn 3" → tạo urgency thật, không fake
  return 'in_stock';
}
```

Không hiển thị con số tồn kho chính xác khi còn nhiều (leak thông tin kinh doanh), chỉ hiện khi `low`.

---

## 3. Frontend

### Trang cần làm

| Route | Rendering | Ghi chú |
|---|---|---|
| `/` | ISR 300s | Hero, 4 sản phẩm nổi bật, giới thiệu lô đang rang |
| `/collections/[slug]` | ISR + `searchParams` | PLP. Filter sidebar, sort, infinite scroll |
| `/products/[slug]` | ISR + tag revalidate | PDP |
| `/products` | ISR | Tất cả sản phẩm |

### PLP — điểm khó

**Filter state nằm trong URL, không nằm trong `useState`.**

```
/collections/all?roast_level=medium,dark&price_max=500000&sort=price_asc
```

Lý do: refresh không mất filter, share link được, back button hoạt động đúng, và Google index được từng combination.

```tsx
// app/collections/[slug]/page.tsx — Server Component
export default async function Page({ params, searchParams }) {
  const filters = parseFilters(searchParams);       // Zod parse, có default
  const data = await api.getProducts({ collection: params.slug, ...filters });
  return (
    <>
      <FilterSidebar facets={data.facets} current={filters} />  {/* client */}
      <ProductGrid initialData={data} filters={filters} />       {/* client, infinite */}
    </>
  );
}
```

- `FilterSidebar` là client component, đổi filter → `router.push` URL mới (dùng `useTransition` để không nhảy layout)
- `ProductGrid` nhận `initialData` từ server, các trang sau fetch bằng `useInfiniteQuery`
- Loading dùng `loading.tsx` + skeleton, không dùng spinner giữa trang

### PDP — variant picker

Đây là component khó nhất Phase 1:

```
Khối lượng:  [250g] [500g] [1kg]
Độ xay:      [Nguyên hạt] [Phin] [Espresso]
```

Yêu cầu:
1. Chọn `1kg` → `Phin` và `Espresso` phải bị **disable** (variant không tồn tại), không phải cho chọn rồi báo lỗi
2. Chọn xong → URL thành `?variant=var_01H...` (share được đúng variant)
3. Đổi variant → giá, ảnh, SKU, trạng thái tồn kho cập nhật không reload trang
4. Variant hết hàng → vẫn chọn được, hiện "Hết hàng" + nút "Thông báo khi có hàng"

```tsx
// Logic: từ tập variant, tính option value nào còn khả dụng
function availableValues(variants: Variant[], selected: Record<string, string>) {
  // Với mỗi option, thử từng value, xem có variant nào khớp với
  // (selected trừ option đang xét) + value này không
}
```

Viết hàm này thành pure function trong `lib/` và unit test nó. Nếu nhồi vào component, bạn sẽ không test được và nó sẽ có bug.

### SEO — yêu cầu nghiệp vụ, không phải trang trí

```tsx
// app/products/[slug]/page.tsx
export async function generateMetadata({ params }) {
  const p = await api.getProduct(params.slug);
  return {
    title: p.seoTitle ?? `${p.name} — Rang Xay`,
    description: p.seoDescription ?? truncate(p.description, 155),
    openGraph: { images: [p.images[0].url], type: 'website' },
    alternates: { canonical: `/products/${p.slug}` },
  };
}
```

Bắt buộc có:
- [ ] JSON-LD `Product` schema với `offers`, `priceCurrency: VND`, `availability`
- [ ] `sitemap.ts` sinh động từ DB (chỉ product `active`)
- [ ] `robots.ts`, chặn `/admin`, `/cart`, `/checkout`
- [ ] Canonical URL, và **filter combination có `noindex`** để tránh duplicate content
- [ ] `next/image` với `sizes` đúng, priority cho ảnh hero
- [ ] Lighthouse mobile: SEO 100, Performance ≥ 90, A11y ≥ 95

### Revalidation khi admin sửa sản phẩm

Phase 4 sẽ có admin, nhưng chuẩn bị cơ chế từ giờ:

```ts
// ISR với tag
fetch(url, { next: { tags: [`product:${slug}`] } });

// Khi API cập nhật product → gọi webhook sang web
POST /api/revalidate  { tag: 'product:cau-dat-honey', secret: '...' }
→ revalidateTag(tag)
```

---

## 4. Test

**Unit (pure, không DB):**
- `availableValues()` — 8 case, gồm trường hợp tổ hợp thiếu
- `stockStatus()` — biên: available = 0, 1, 5, 6; roastDate hôm nay / mai
- `parseFilters()` — input rác, thiếu param, giá trị ngoài enum → default an toàn
- `encodeCursor/decodeCursor` — round-trip, cursor bị sửa → throw

**Integration (Testcontainers):**
- Cursor pagination: 50 sản phẩm, đi hết 3 trang, không lặp không thiếu
- Insert sản phẩm mới giữa lúc phân trang → vẫn nhất quán
- Filter kết hợp 3 điều kiện → khớp với count query độc lập
- Product `draft`/`archived` không xuất hiện ở endpoint public
- View `variant_availability` trả đúng khi allocation = 0

**E2E (Playwright):**
- Vào PLP → filter theo roast_level → URL đổi → grid đổi → refresh giữ nguyên kết quả
- Vào PDP → đổi variant → giá đổi → tổ hợp không tồn tại bị disable

---

## Definition of Done

- [ ] Seed data đủ 6 sản phẩm với các case khó ở trên
- [ ] View `variant_availability` đã tồn tại, có sẵn khung cho reservation/sold
- [ ] Không có cột `stock` nào trên `variants`
- [ ] Cursor pagination có test nhất quán khi dữ liệu thay đổi
- [ ] Variant picker disable đúng tổ hợp không tồn tại
- [ ] Ngày rang hiển thị trên PDP, pre-order hiển thị đúng
- [ ] Lighthouse mobile PDP: SEO 100, Perf ≥ 90, A11y ≥ 95
- [ ] JSON-LD validate qua Google Rich Results Test
- [ ] Sitemap sinh từ DB, chỉ chứa product active
- [ ] Đã deploy lên production qua CI, có ảnh thật (không placeholder)
- [ ] ADR: vì sao tồn kho là view thay vì cột

---

## Backlog (làm sau nếu còn thời gian)

- Smart collection tự động theo `rule` jsonb
- Ảnh riêng theo variant
- "Thông báo khi có hàng" (back-in-stock notification)
- Product comparison
