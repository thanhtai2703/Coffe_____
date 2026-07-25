# Phase 0 — Setup & Walking Skeleton

| | |
|---|---|
| **Thời lượng** | 1 tuần (~12h) |
| **Mục tiêu** | Một app rỗng nhưng **đã live trên internet**, có CI/CD hoàn chỉnh |
| **Deliverable** | URL production trả về trang "Rang Xay" + `/v1/health` xanh |

---

## Tại sao phase này đi trước

Đây là phase duy nhất bạn được dùng kỹ năng DevOps, và bạn nên làm nó **thật nhanh** rồi bỏ lại phía sau. Xong Phase 0, pipeline không được đụng vào nữa trừ khi thêm bước test.

Lợi ích của việc deploy từ tuần đầu: mọi feature sau đó đều được ship thật, không có "big bang deploy" cuối dự án. Và bạn có URL để gửi cho người khác xem tiến độ.

---

## Scope

### In scope
- Monorepo pnpm + Turborepo
- NestJS API với `/v1/health`, `/v1/ready`
- Next.js web với 1 trang tĩnh, gọi được API
- Docker Compose local: Postgres + Redis
- Drizzle setup + migration đầu tiên (bảng `_meta` trống cũng được)
- Dockerfile multi-stage cho api và web
- GitHub Actions: lint → typecheck → test → build → push GHCR → deploy
- Deploy Fly.io (hoặc VPS + Compose + Caddy)
- Preview environment cho PR
- Sentry + structured logging
- Error envelope + exception filter (theo `01-ARCHITECTURE.md`)
- 1 unit test và 1 e2e test làm mẫu (để CI có gì mà chạy)

### Out of scope
- Bất kỳ bảng dữ liệu nghiệp vụ nào
- Auth
- UI design

---

## Task breakdown

### Ngày 1 — Monorepo & skeleton

```bash
mkdir rangxay && cd rangxay
pnpm init
# pnpm-workspace.yaml: packages: ['apps/*', 'packages/*']

pnpm dlx create-next-app@latest apps/web --ts --tailwind --app --eslint
pnpm dlx @nestjs/cli new apps/api --skip-git --package-manager pnpm

pnpm add -D turbo -w
```

- `packages/contracts`: package rỗng export `errors.ts` (từ `01-ARCHITECTURE.md`)
- `packages/config`: tsconfig base + eslint config, các app extend từ đây
- Path alias `@rangxay/contracts` hoạt động ở cả web và api

**Checkpoint:** `pnpm turbo run build` xanh cả 2 app.

### Ngày 2 — Local infra & DB

`infra/compose.yml`:

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_PASSWORD: dev
      POSTGRES_DB: rangxay
    ports: ['5432:5432']
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U postgres']
      interval: 5s
  redis:
    image: redis:7-alpine
    ports: ['6379:6379']
volumes:
  pgdata:
```

- Drizzle config + `drizzle-kit generate` / `migrate`
- Script `pnpm db:migrate`, `pnpm db:studio`, `pnpm db:reset`
- Env validation bằng Zod ở boot: thiếu biến → crash ngay với message rõ ràng, không chạy tiếp

```ts
// apps/api/src/config/env.ts
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  PORT: z.coerce.number().default(3001),
});
export const env = envSchema.parse(process.env); // fail fast
```

**Checkpoint:** `docker compose up -d && pnpm db:migrate` chạy sạch. Một lệnh duy nhất `pnpm dev` dựng được toàn bộ môi trường local.

### Ngày 3 — API foundation

- Global exception filter → error envelope đúng format
- Request-ID interceptor: đọc `x-request-id` hoặc sinh mới, gắn vào log context
- Pino logger, structured JSON, redact `authorization`/`cookie`
- Zod validation pipe (dùng `nestjs-zod` hoặc tự viết pipe 20 dòng)
- `/v1/health` → `{ status: 'ok' }` (không check dependency)
- `/v1/ready` → ping DB + Redis, fail thì 503
- CORS cho origin của web
- `worker.ts`: entrypoint riêng, tạo BullMQ Worker rỗng, không listen HTTP

**Checkpoint:** curl `/v1/ready` khi tắt Postgres → 503. Log ra JSON có `requestId`.

### Ngày 4 — Web foundation

- `lib/api-client.ts`: wrapper fetch, tự parse error envelope thành `ApiError` có `.code`
- Layout `(shop)` với header/footer tối giản
- Trang `/` gọi `/v1/health` server-side, hiển thị trạng thái
- TanStack Query provider + devtools
- shadcn/ui init, add `button card`
- Sentry cả 2 app

```ts
// lib/api-client.ts — điểm quan trọng: FE làm việc với code, không phải message
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown,
    public status?: number,
  ) { super(message); }
}
```

**Checkpoint:** trang chủ hiển thị được data từ API. Tắt API → hiện error state tử tế, không phải trang trắng.

### Ngày 5 — Docker & CI

`apps/api/Dockerfile` (multi-stage, cùng image cho api và worker, khác `CMD`):

```dockerfile
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/*/package.json packages/
RUN pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm --filter api build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/apps/api/dist ./dist
USER node
CMD ["node", "dist/main.js"]
```

`.github/workflows/ci.yml`:

```yaml
name: CI
on: [push, pull_request]

jobs:
  quality:
    runs-on: ubuntu-latest
    services:
      postgres: { image: postgres:16, env: { POSTGRES_PASSWORD: dev }, ports: ['5432:5432'] }
      redis:    { image: redis:7, ports: ['6379:6379'] }
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm turbo run lint typecheck
      - run: pnpm db:migrate
      - run: pnpm turbo run test
      - run: pnpm turbo run build

  docker:
    needs: quality
    if: github.ref == 'refs/heads/main'
    # build + push GHCR, tag = sha
```

**Yêu cầu:** CI phải chạy dưới 5 phút. Nếu chậm hơn, cache pnpm store + Turborepo remote cache.

### Ngày 6 — Deploy & preview env

- Fly.io: 2 app (`rangxay-api`, `rangxay-web`) + Fly Postgres + Upstash Redis
- **Migration chạy trong `release_command`**, trước khi rollout instance mới
- Deploy workflow trên `main`, health check gate
- Preview env: workflow trên PR → `fly deploy --app rangxay-pr-${{ github.event.number }}`, comment URL vào PR, destroy khi PR close
- Secrets qua `fly secrets set`, không có secret nào trong repo

```toml
# fly.toml (api)
[deploy]
  release_command = "node dist/db/migrate.js"
  strategy = "rolling"

[[services.http_checks]]
  path = "/v1/ready"
  grace_period = "10s"

[processes]
  app = "node dist/main.js"
  worker = "node dist/worker.js"
```

### Ngày 7 — Chốt phase

- README: kiến trúc, cách chạy local, cách deploy
- ADR 0001: chọn monorepo + tách API riêng
- ADR 0002: chọn Drizzle thay vì Prisma
- Copy các file plan `.md` này vào `docs/plan/`
- 1 Playwright test: mở `/`, thấy chữ "Rang Xay"
- Tạo GitHub Project board, đưa toàn bộ task Phase 1 vào

---

## Definition of Done

- [ ] `git clone && pnpm i && pnpm dev` → chạy được, không cần đọc thêm hướng dẫn
- [ ] Push `main` → CI xanh → tự deploy → URL public cập nhật, không cần thao tác tay
- [ ] Mở PR → có preview URL riêng trong comment
- [ ] `/v1/ready` phản ánh đúng trạng thái DB/Redis
- [ ] Log production là JSON có `requestId`
- [ ] Lỗi cố ý ở API → thấy trong Sentry, có source map đúng dòng
- [ ] Migration tự chạy khi deploy, rollout rolling không downtime
- [ ] Không có secret nào trong git history
- [ ] CI < 5 phút
- [ ] Đã ghi 2 ADR

---

## Cảnh báo cho phase này

Đây là phase bạn dễ tiêu 4 tuần nhất, vì nó nằm trong vùng thoải mái của bạn. **Đặt hẹn giờ 7 ngày.** Hết hạn thì dù pipeline chưa "đẹp" cũng phải sang Phase 1.

Nếu thấy mình đang làm những việc sau, dừng lại ngay:
- Viết Terraform cho Fly.io
- Setup ArgoCD / Kubernetes
- Dựng Grafana dashboard
- Tối ưu Docker image từ 180MB xuống 120MB
- Viết custom GitHub Action

Pipeline "đủ tốt" bây giờ có giá trị hơn pipeline hoàn hảo trong 3 tuần nữa.
