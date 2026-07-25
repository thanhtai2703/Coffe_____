# Rang Xay — Kế hoạch phát triển

> Tài liệu gốc (source of truth) của dự án. Mọi phase file đều tham chiếu về đây.
> Khi có quyết định thay đổi phạm vi hoặc kiến trúc, sửa file này trước, sửa phase file sau.

| | |
|---|---|
| **Tên dự án** | Rang Xay — shop cà phê đặc sản rang theo lô |
| **Mục tiêu cá nhân** | Chuyển từ DevOps/Cloud sang Full-stack. Trọng tâm 85% application, 15% infra |
| **Thời lượng dự kiến** | 12–16 tuần (part-time, ~10–15h/tuần) |
| **Trạng thái** | Phase 0 — chưa bắt đầu |

---

## 1. Vấn đề & định vị sản phẩm

Một roastery nhỏ rang cà phê theo lô (batch), mỗi lô có ngày rang cụ thể và số lượng giới hạn. Khách hàng đặc sản quan tâm **độ tươi** (ngày rang) hơn là giá, và thường mua lặp lại cùng một loại hạt.

Các nền tảng phổ thông (Shopee, website Woo) không mô hình hóa được:
- Tồn kho theo lô có ngày rang, hàng bán trước khi rang (pre-order lô sắp tới)
- Variant nhiều chiều: khối lượng × độ xay
- Đăng ký nhận định kỳ với quyền skip/pause/đổi loại hạt

**Định vị:** không phải "một cái shop nữa", mà là shop có nghiệp vụ tồn kho theo lô + subscription.

### Vì sao chọn đề tài này để học full-stack

| Yêu cầu học tập | Đề tài đáp ứng ở đâu |
|---|---|
| Data modeling phi tầm thường | Product → Option → Variant, tồn kho theo Batch |
| Concurrency thật | 2 khách mua đơn vị cuối của một lô |
| Distributed systems cơ bản | Payment webhook: trùng lặp, sai thứ tự |
| State machine | Order lifecycle, Subscription lifecycle |
| Background job | Nhả reservation hết hạn, dunning, sinh đơn định kỳ |
| SSR/SEO như yêu cầu nghiệp vụ | Trang catalog & product detail |
| UI phức tạp | Admin panel, bulk edit, coupon builder |

---

## 2. Người dùng & user story chính

### Persona A — Khách hàng (Linh, 29t, dân văn phòng)
Uống phin mỗi sáng, mua 500g/tháng, quan tâm hạt mới rang.

```
Là khách hàng, tôi muốn thấy ngày rang của lô hàng trước khi mua,
để biết cà phê tôi nhận được có tươi hay không.

Là khách hàng, tôi muốn đăng ký nhận 500g mỗi tháng và được phép
bỏ qua một kỳ khi đi công tác, để không bị tồn hàng ở nhà.

Là khách hàng chưa có tài khoản, tôi muốn thêm hàng vào giỏ ngay,
để không bị chặn bởi form đăng ký.
```

### Persona B — Chủ shop / Admin (Tuấn)
Rang 2 lô/tuần, tự đóng gói và gửi hàng.

```
Là chủ shop, tôi muốn tạo một lô rang với ngày rang và số lượng,
để mở bán trước khi lô được rang xong.

Là chủ shop, tôi muốn xem danh sách đơn cần đóng gói hôm nay,
để không bỏ sót đơn nào.

Là chủ shop, tôi muốn hoàn tiền một phần cho khách khi thiếu hàng,
để xử lý sự cố mà không phải hủy cả đơn.
```

### Ngoài phạm vi (Non-goals)
Ghi rõ để chống scope creep:
- ❌ Nhiều người bán (marketplace)
- ❌ App mobile native
- ❌ Đa ngôn ngữ / đa tiền tệ (chỉ VND)
- ❌ Tích hợp API vận chuyển thật (chỉ nhập mã vận đơn tay)
- ❌ Recommendation engine, A/B testing, CDP

---

## 3. Domain model tổng quan

```
Organization (1 shop, để sẵn cho multi-tenant tương lai)
│
├── Product ──┬── ProductOption ── ProductOptionValue
│             │      (Khối lượng)      (250g, 500g, 1kg)
│             │      (Độ xay)          (Nguyên hạt, Phin, Espresso)
│             │
│             └── Variant (tổ hợp option values, có SKU + giá riêng)
│                    │
│                    └── BatchAllocation ── Batch (ngày rang, tổng lượng)
│
├── Cart ── CartItem ──> Variant (snapshot giá)
│
├── Order ── OrderItem ──> Variant (snapshot toàn bộ)
│     ├── OrderEvent (timeline, append-only)
│     ├── Payment ── PaymentEvent (raw webhook)
│     └── Fulfillment (mã vận đơn)
│
├── Subscription ── SubscriptionCycle ──> Order
│
└── Coupon ── CouponRedemption
```

### 5 quyết định thiết kế cốt lõi

1. **Tiền luôn là số nguyên VND.** Không dùng float ở bất cứ đâu. Cột `bigint`, tên biến kèm đơn vị: `unitPriceVnd`.
2. **Snapshot mọi thứ vào Order.** Order không JOIN sang Product để lấy tên/giá. Sản phẩm đổi giá hay bị xóa thì đơn cũ vẫn hiển thị đúng như lúc mua.
3. **Tồn kho là kết quả tính toán, không phải một con số được sửa.** `available = batch.quantity - SUM(reservations) - SUM(sold)`. Không bao giờ `UPDATE stock = stock - 1` từ application code.
4. **Timeline là append-only.** `OrderEvent` chỉ insert, không update/delete. Trạng thái hiện tại của order là cột denormalized nhưng phải suy ra được từ event.
5. **Tất cả endpoint gây side effect đều nhận Idempotency-Key.** Tạo order, thanh toán, refund.

---

## 4. Kiến trúc hệ thống

```
┌─────────────────────────────────────────────────────────┐
│ Browser                                                 │
└───────────────┬─────────────────────────────────────────┘
                │
        ┌───────▼─────────┐         ┌──────────────────┐
        │ Next.js (web)   │◄────────┤ Stripe / PayOS   │
        │ SSR/ISR catalog │         │ (hosted checkout)│
        │ CSR cart+admin  │         └────────┬─────────┘
        └───────┬─────────┘                  │ webhook
                │ REST /v1                   │
        ┌───────▼─────────────────────────────▼────────┐
        │ NestJS API                                   │
        │  modules: catalog, cart, order, payment,     │
        │           inventory, admin, subscription     │
        └───┬──────────────┬─────────────────┬─────────┘
            │              │                 │
      ┌─────▼────┐   ┌─────▼─────┐    ┌──────▼──────┐
      │ Postgres │   │  Redis    │    │  R2 / S3    │
      │          │   │ cache+    │    │  images     │
      │          │   │ BullMQ    │    └─────────────┘
      └──────────┘   └─────┬─────┘
                           │
                     ┌─────▼──────┐
                     │ Worker     │
                     │ - release  │
                     │   reserve  │
                     │ - email    │
                     │ - dunning  │
                     │ - cron sub │
                     └────────────┘
```

**Vì sao tách API riêng thay vì dùng Server Actions cho tất cả:** bạn cần học API design, versioning, contract, error envelope, auth bằng token — những thứ vị trí full-stack thật sự dùng. Server Actions tiện nhưng che mất tầng đó.

**Vì sao Worker là process riêng:** để job không chết cùng deploy web, và để bạn thấy được vấn đề "cùng codebase, khác entrypoint".

Chi tiết kiến trúc, convention code, API contract → xem `01-ARCHITECTURE.md`.

---

## 5. Tech stack & lý do

| Tầng | Chọn | Lý do / lựa chọn bị loại |
|---|---|---|
| Language | TypeScript toàn bộ | Một ngôn ngữ, share type + Zod schema giữa FE/BE |
| Backend | NestJS | Có structure sẵn (module/DI/guard) → bạn học pattern thay vì tự phát minh. Loại Express (quá tự do), loại Fastify thuần (ít structure) |
| DB | PostgreSQL | Transaction, row lock, JSONB, full-text search — cần cả 4 |
| ORM | Drizzle | SQL-first, migration đọc được, không có magic. Loại Prisma vì che mất SQL — mà bạn đang cần học SQL |
| Cache/Queue | Redis + BullMQ | Delayed job có thể cancel — đúng nhu cầu reservation TTL |
| Frontend | Next.js App Router | SSR cho SEO catalog là yêu cầu nghiệp vụ thật |
| Data fetching | TanStack Query | Optimistic update, cache invalidation |
| UI | Tailwind + shadcn/ui | Sở hữu code component, không bị lock vào design system |
| Form | React Hook Form + Zod | Zod schema dùng chung với backend DTO |
| Payment | Stripe test mode | Có sẵn Subscription API cho Phase 5. Đổi PayOS sandbox nếu muốn sát VN |
| Email | Resend + React Email | Viết email bằng React, preview local |
| Test | Vitest + Testcontainers + Playwright | Unit cho logic tiền/tồn kho, integration có DB thật, e2e 3 luồng chính |

---

## 6. Yêu cầu phi chức năng (NFR)

Đặt số cụ thể để có thể kiểm chứng, không viết "phải nhanh".

| Hạng mục | Mục tiêu |
|---|---|
| Trang catalog TTFB | < 300ms (ISR cache hit) |
| API p95 | < 200ms cho read, < 500ms cho write |
| Lighthouse (mobile, PLP + PDP) | Performance ≥ 90, SEO = 100, A11y ≥ 95 |
| Oversell | **Bằng 0.** Có test đồng thời chứng minh |
| Sai lệch tiền | **Bằng 0 đồng.** Tổng dòng + phí = tổng đơn, luôn đúng |
| Webhook | Idempotent, chịu được trùng lặp và sai thứ tự |
| Test coverage | ≥ 80% cho `modules/order`, `modules/inventory`, `lib/money` |
| Uptime demo | Không cam kết SLA, nhưng deploy phải zero-downtime |

---

## 7. Roadmap & lộ trình phase

```
Phase 0  Setup & Walking Skeleton        1 tuần   → deploy được từ ngày đầu
Phase 1  Catalog & Data Model            3 tuần   → khách xem được hàng
Phase 2  Cart & Guest Session            2 tuần   → khách chọn được hàng
Phase 3  Checkout, Payment, Inventory    4 tuần   → khách mua được hàng  ★ khó nhất
Phase 4  Admin Panel & Operations        3 tuần   → shop bán được hàng
Phase 5  Subscription & Polish           3 tuần   → shop bán lặp lại được
```

| Phase | File | Deliverable đánh giá được |
|---|---|---|
| 0 | `02-PHASE-0-SETUP.md` | URL production live, CI xanh, 1 endpoint health |
| 1 | `03-PHASE-1-CATALOG.md` | Duyệt + filter sản phẩm, PDP có ngày rang, SEO 100 |
| 2 | `04-PHASE-2-CART.md` | Giỏ hàng cho guest, merge khi login đúng mọi edge case |
| 3 | `05-PHASE-3-CHECKOUT.md` | Mua thật bằng thẻ test, không oversell, webhook idempotent |
| 4 | `06-PHASE-4-ADMIN.md` | Vận hành trọn vòng: tạo lô → xử lý đơn → refund |
| 5 | `07-PHASE-5-SUBSCRIPTION.md` | Subscription chạy qua ≥ 2 kỳ, có dunning |

### Nguyên tắc xuyên suốt

1. **Deploy cuối Phase 0**, không phải cuối dự án. Mọi phase sau đều đi qua đúng pipeline đó.
2. **Mỗi phase kết thúc bằng một demo được** — quay video 60s, viết 1 đoạn changelog. Đây chính là nội dung portfolio về sau.
3. **Logic tiền và tồn kho viết test trước UI.** Pure function + Vitest, chạy trong 1 giây.
4. **Không đụng vào Kubernetes.** Xem mục 8.
5. **Nếu một phase trượt hạn > 50%, cắt scope, không kéo dài.** Ghi phần cắt vào backlog cuối file phase đó.

---

## 8. Ranh giới infra — đọc lại mỗi khi thấy muốn refactor infra

Bạn là DevOps. Bản năng của bạn sẽ kéo bạn về vùng an toàn: EKS, Terraform module, ArgoCD, service mesh, Grafana dashboard 40 panel. Nếu để nó thắng, sau 4 tháng bạn có một infra tuyệt đẹp phục vụ một app 5 màn hình — và vẫn chưa học được full-stack.

**Được phép:**
- GitHub Actions: lint → typecheck → test → build → push GHCR → deploy
- Deploy: Fly.io / Railway, hoặc 1 VPS $5 với Docker Compose + Caddy
- Preview environment cho mỗi PR (Fly/Vercel làm sẵn)
- Migration tự động chạy trước khi rollout
- Sentry + structured log + `/health`, `/ready`

**Không được phép trong 16 tuần này:**
- Kubernetes, Helm, ArgoCD
- Terraform (deploy target quá nhỏ, không đáng)
- Self-host Prometheus/Grafana/Loki
- Multi-region, autoscaling, load test
- Microservices (2 process: `api` và `worker`, hết)

**Kiểm tra:** thời gian dành cho infra ≤ 15% tổng thời gian. Nếu vượt, dừng và quay lại code feature.

---

## 9. Cấu trúc repo

```
rangxay/
├── apps/
│   ├── api/          NestJS — modules, worker entrypoint riêng
│   └── web/          Next.js App Router
├── packages/
│   ├── contracts/    Zod schema + type dùng chung FE/BE
│   └── config/       eslint, tsconfig base
├── docs/
│   ├── plan/         ← các file .md này
│   ├── adr/          Architecture Decision Records
│   └── api/          OpenAPI export
├── infra/
│   ├── docker/
│   └── compose.yml   postgres + redis cho local dev
└── .github/workflows/
```

Monorepo bằng pnpm workspace + Turborepo. Đủ đơn giản, và cho phép share Zod schema — đây là lợi ích chính của TS full-stack, đừng bỏ.

---

## 10. Rủi ro

| Rủi ro | Xác suất | Giảm thiểu |
|---|---|---|
| Mô hình variant sai ở Phase 1, phải viết lại Phase 3 | Cao | Dành hẳn 2 ngày làm data model + viết seed data đủ khó (1 product 9 variant) trước khi code |
| Sa vào infra | **Rất cao** | Mục 8. Tự kiểm tra mỗi cuối tuần |
| Bỏ dở sau Phase 3 vì đã "đủ ấn tượng" | Trung bình | Admin panel (Phase 4) mới là nơi thể hiện năng lực UI. Đừng bỏ |
| Phase 3 quá khó, mất động lực | Trung bình | Chia nhỏ: reservation trước, payment sau, webhook sau nữa. Mỗi bước có test riêng |
| Perfectionism ở UI | Trung bình | shadcn/ui mặc định. Không tự thiết kế design system |

---

## 11. Tiêu chí "dự án hoàn thành"

- [ ] Có URL public, ai cũng mua được bằng thẻ test Stripe
- [ ] Admin panel vận hành được trọn vòng đời đơn hàng
- [ ] Subscription đã chạy qua ít nhất 2 kỳ thật (dùng cron rút ngắn để test)
- [ ] Test suite chạy trong CI < 5 phút, coverage ≥ 80% ở 3 module lõi
- [ ] Có test chứng minh: không oversell, webhook idempotent, tiền không lệch
- [ ] README có kiến trúc, screenshot, demo video, hướng dẫn chạy local 1 lệnh
- [ ] Có ≥ 5 ADR ghi lại các quyết định đánh đổi
