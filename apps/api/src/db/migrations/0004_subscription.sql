-- ============ SUBSCRIPTION ============
CREATE TABLE IF NOT EXISTS subscriptions (
  id                 text PRIMARY KEY,          -- sub_<ulid>
  user_id            text NOT NULL REFERENCES users,
  status             text NOT NULL,             -- active|paused|past_due|cancelled|expired
  interval_unit      text NOT NULL,             -- week|month
  interval_count     int NOT NULL DEFAULT 1,
  anchor_day         int,                       -- 1-28 for month, NULL for week
  next_billing_at    timestamptz NOT NULL,
  current_cycle      int NOT NULL DEFAULT 0,
  ship_recipient     text NOT NULL,
  ship_phone         text NOT NULL,
  ship_line1         text NOT NULL,
  ship_ward          text NOT NULL,
  ship_district      text NOT NULL,
  ship_province      text NOT NULL,
  email              text NOT NULL DEFAULT '',
  payment_method_ref text,
  discount_percent   int NOT NULL DEFAULT 5,
  failed_attempts    int NOT NULL DEFAULT 0,
  last_failure_at    timestamptz,
  started_at         timestamptz NOT NULL DEFAULT now(),
  paused_until       timestamptz,
  cancelled_at       timestamptz,
  cancel_reason      text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (anchor_day IS NULL OR anchor_day BETWEEN 1 AND 28)
);
CREATE INDEX IF NOT EXISTS subscriptions_due_idx
  ON subscriptions (next_billing_at) WHERE status IN ('active', 'past_due');
CREATE INDEX IF NOT EXISTS subscriptions_user_idx ON subscriptions (user_id);

CREATE TABLE IF NOT EXISTS subscription_items (
  id              text PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
  variant_id      text NOT NULL REFERENCES variants,
  quantity        int NOT NULL CHECK (quantity > 0),
  UNIQUE (subscription_id, variant_id)
);

-- Key table for cron idempotency: UNIQUE(subscription_id, cycle_number).
CREATE TABLE IF NOT EXISTS subscription_cycles (
  id              text PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
  cycle_number    int NOT NULL,
  scheduled_at    timestamptz NOT NULL,
  status          text NOT NULL,       -- scheduled|skipped|processing|succeeded|failed
  order_id        text REFERENCES orders,
  attempt_count   int NOT NULL DEFAULT 0,
  last_error      text,
  processed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, cycle_number)
);

CREATE TABLE IF NOT EXISTS subscription_events (
  id              bigserial PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
  type            text NOT NULL,
  actor_type      text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscription_events_sub_idx ON subscription_events (subscription_id, id);

-- ============ FULL-TEXT SEARCH ============
-- unaccent lets a search for "cau dat" match "Cầu Đất".
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Immutable wrapper so the generated column can call unaccent.
CREATE OR REPLACE FUNCTION rx_immutable_unaccent(text)
RETURNS text AS $$
  SELECT public.unaccent('public.unaccent', $1);
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', rx_immutable_unaccent(coalesce(name, ''))), 'A') ||
    setweight(to_tsvector('simple', rx_immutable_unaccent(coalesce(origin, ''))), 'B') ||
    setweight(to_tsvector('simple', rx_immutable_unaccent(array_to_string(tasting_notes, ' '))), 'B') ||
    setweight(to_tsvector('simple', rx_immutable_unaccent(coalesce(description, ''))), 'D')
  ) STORED;

CREATE INDEX IF NOT EXISTS products_search_idx ON products USING gin (search_vector);
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
