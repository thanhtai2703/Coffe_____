-- ============ ORDER NUMBER SEQUENCE ============
-- Human-facing order numbers must be gap-tolerant but race-free.
-- A sequence gives us a monotonic counter without COUNT(*)+1 races.
CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1;

-- ============ ORDER ============
CREATE TABLE IF NOT EXISTS orders (
  id                 text PRIMARY KEY,           -- ord_<ulid>
  number             text NOT NULL UNIQUE,       -- RX-2026-000123
  user_id            text REFERENCES users,      -- NULL = guest checkout
  cart_id            text REFERENCES carts,
  email              text NOT NULL,
  phone              text NOT NULL,
  status             text NOT NULL DEFAULT 'pending',
  lookup_token       text NOT NULL,              -- extra secret for guest lookup
  -- SNAPSHOT shipping address, no FK
  ship_recipient     text NOT NULL,
  ship_phone         text NOT NULL,
  ship_line1         text NOT NULL,
  ship_ward          text NOT NULL,
  ship_district      text NOT NULL,
  ship_province      text NOT NULL,
  ship_note          text,
  -- MONEY: all bigint VND, must reconcile
  subtotal_vnd       bigint NOT NULL,
  discount_vnd       bigint NOT NULL DEFAULT 0,
  shipping_vnd       bigint NOT NULL DEFAULT 0,
  total_vnd          bigint NOT NULL,
  refunded_vnd       bigint NOT NULL DEFAULT 0,
  coupon_code        text,
  reserve_expires_at timestamptz,
  placed_at          timestamptz,
  cancelled_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (total_vnd = subtotal_vnd - discount_vnd + shipping_vnd),
  CHECK (refunded_vnd >= 0 AND refunded_vnd <= total_vnd)
);
CREATE INDEX IF NOT EXISTS orders_user_created_idx ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_active_status_idx ON orders (status) WHERE status IN ('paid', 'processing');
CREATE INDEX IF NOT EXISTS orders_reserve_expiry_idx ON orders (reserve_expires_at) WHERE status = 'awaiting_payment';

CREATE TABLE IF NOT EXISTS order_items (
  id                text PRIMARY KEY,
  order_id          text NOT NULL REFERENCES orders ON DELETE CASCADE,
  variant_id        text REFERENCES variants ON DELETE SET NULL,
  -- FULL SNAPSHOT — order must render even if the variant is gone
  sku               text NOT NULL,
  product_name      text NOT NULL,
  variant_label     text NOT NULL,
  image_url         text,
  unit_price_vnd    bigint NOT NULL,
  quantity          int NOT NULL CHECK (quantity > 0),
  line_subtotal_vnd bigint NOT NULL,
  line_discount_vnd bigint NOT NULL DEFAULT 0,
  line_total_vnd    bigint NOT NULL,
  batch_id          text REFERENCES batches,
  roast_date        date,
  refunded_qty      int NOT NULL DEFAULT 0,
  CHECK (line_subtotal_vnd = unit_price_vnd * quantity),
  CHECK (line_total_vnd = line_subtotal_vnd - line_discount_vnd),
  CHECK (line_discount_vnd >= 0 AND line_discount_vnd <= line_subtotal_vnd)
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

-- ============ ORDER TIMELINE (append-only) ============
CREATE TABLE IF NOT EXISTS order_events (
  id          bigserial PRIMARY KEY,
  order_id    text NOT NULL REFERENCES orders ON DELETE CASCADE,
  type        text NOT NULL,
  from_status text,
  to_status   text,
  actor_type  text NOT NULL,        -- customer|staff|system|webhook
  actor_id    text,
  payload     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events (order_id, id);

-- ============ INVENTORY RESERVATION ============
CREATE TABLE IF NOT EXISTS inventory_reservations (
  id           text PRIMARY KEY,              -- rsv_<ulid>
  variant_id   text NOT NULL REFERENCES variants,
  batch_id     text NOT NULL REFERENCES batches,
  order_id     text NOT NULL REFERENCES orders ON DELETE CASCADE,
  quantity     int NOT NULL CHECK (quantity > 0),
  status       text NOT NULL,                 -- held | committed | released
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  released_at  timestamptz,
  committed_at timestamptz
);
CREATE INDEX IF NOT EXISTS inventory_reservations_active_idx
  ON inventory_reservations (variant_id, batch_id, status)
  WHERE status IN ('held', 'committed');
CREATE INDEX IF NOT EXISTS inventory_reservations_expiry_idx
  ON inventory_reservations (expires_at) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS inventory_reservations_order_idx ON inventory_reservations (order_id);

-- ============ PAYMENT ============
CREATE TABLE IF NOT EXISTS payments (
  id               text PRIMARY KEY,          -- pay_<ulid>
  order_id         text NOT NULL REFERENCES orders,
  provider         text NOT NULL,
  provider_ref     text,
  amount_vnd       bigint NOT NULL,
  status           text NOT NULL,             -- created|pending|succeeded|failed|cancelled
  method           text,
  failure_code     text,
  failure_message  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_ref_unique
  ON payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_order_idx ON payments (order_id);

-- The most important table for webhook idempotency.
CREATE TABLE IF NOT EXISTS payment_events (
  id                bigserial PRIMARY KEY,
  provider          text NOT NULL,
  provider_event_id text NOT NULL,            -- evt_xxx
  type              text NOT NULL,
  payload           jsonb NOT NULL,           -- raw, replayable
  signature_ok      boolean NOT NULL,
  processed_at      timestamptz,
  process_error     text,
  received_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)        -- DB-level duplicate guard
);

CREATE TABLE IF NOT EXISTS refunds (
  id           text PRIMARY KEY,
  order_id     text NOT NULL REFERENCES orders,
  payment_id   text NOT NULL REFERENCES payments,
  provider_ref text,
  amount_vnd   bigint NOT NULL CHECK (amount_vnd > 0),
  reason       text NOT NULL,
  status       text NOT NULL,                 -- pending|succeeded|failed
  created_by   text REFERENCES users,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refunds_order_idx ON refunds (order_id);

-- ============ COUPON ============
CREATE TABLE IF NOT EXISTS coupons (
  id                   text PRIMARY KEY,
  code                 text NOT NULL,
  code_normalized      text NOT NULL UNIQUE,   -- lower(trim(code)); citext extension not assumed
  type                 text NOT NULL,          -- percentage|fixed_amount|free_shipping
  value                bigint NOT NULL,
  min_subtotal_vnd     bigint NOT NULL DEFAULT 0,
  max_discount_vnd     bigint,
  applies_to           jsonb,
  usage_limit_total    int,
  usage_limit_per_user int DEFAULT 1,
  used_count           int NOT NULL DEFAULT 0,
  starts_at            timestamptz NOT NULL DEFAULT now(),
  ends_at              timestamptz,
  is_active            boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id         text PRIMARY KEY,
  coupon_id  text NOT NULL REFERENCES coupons,
  order_id   text NOT NULL REFERENCES orders,
  user_id    text REFERENCES users,
  email      text NOT NULL,
  amount_vnd bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, order_id)
);
CREATE INDEX IF NOT EXISTS coupon_redemptions_email_idx ON coupon_redemptions (coupon_id, email);
CREATE INDEX IF NOT EXISTS coupon_redemptions_user_idx ON coupon_redemptions (coupon_id, user_id);

-- ============ IDEMPOTENCY KEYS ============
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key           text PRIMARY KEY,
  user_id       text,
  endpoint      text NOT NULL,
  request_hash  text NOT NULL,
  status        text NOT NULL,       -- in_progress | completed
  response_code int,
  response_body jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

-- ============ SENT EMAILS (idempotent notifications) ============
CREATE TABLE IF NOT EXISTS sent_emails (
  id         text PRIMARY KEY,
  order_id   text NOT NULL REFERENCES orders ON DELETE CASCADE,
  type       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, type)
);

-- ============ EXTEND INVENTORY VIEW ============
-- Phase 1 view returned available = allocated. Now subtract active
-- held (not yet expired) and committed reservations. Public catalog
-- reads keep the same shape.
CREATE OR REPLACE VIEW variant_availability AS
SELECT
  ba.variant_id,
  ba.batch_id,
  ba.quantity                                                       AS allocated,
  COALESCE(r.held, 0)                                               AS reserved,
  COALESCE(r.committed, 0)                                          AS sold,
  ba.quantity - COALESCE(r.held, 0) - COALESCE(r.committed, 0)      AS available
FROM batch_allocations ba
JOIN batches b ON b.id = ba.batch_id
LEFT JOIN (
  SELECT
    variant_id,
    batch_id,
    SUM(quantity) FILTER (WHERE status = 'held' AND expires_at > now())::int      AS held,
    SUM(quantity) FILTER (WHERE status = 'committed')::int                        AS committed
  FROM inventory_reservations
  GROUP BY variant_id, batch_id
) r ON r.variant_id = ba.variant_id AND r.batch_id = ba.batch_id
WHERE b.status IN ('planned', 'roasted');
