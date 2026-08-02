-- ============ FULFILLMENT ============
CREATE TABLE IF NOT EXISTS fulfillments (
  id            text PRIMARY KEY,           -- ful_<ulid>
  order_id      text NOT NULL REFERENCES orders,
  carrier       text NOT NULL,              -- ghn|vtp|self_delivery
  tracking_code text,
  tracking_url  text,
  status        text NOT NULL,              -- pending|shipped|delivered|returned
  shipped_at    timestamptz,
  delivered_at  timestamptz,
  created_by    text REFERENCES users,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fulfillments_order_idx ON fulfillments (order_id);

CREATE TABLE IF NOT EXISTS fulfillment_items (
  fulfillment_id text NOT NULL REFERENCES fulfillments ON DELETE CASCADE,
  order_item_id  text NOT NULL REFERENCES order_items,
  quantity       int NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (fulfillment_id, order_item_id)
);

-- ============ AUDIT LOG ============
-- Written from the service layer (needs actor from request context), not a DB trigger.
CREATE TABLE IF NOT EXISTS audit_logs (
  id          bigserial PRIMARY KEY,
  actor_id    text REFERENCES users,
  actor_email text NOT NULL,
  action      text NOT NULL,               -- product.update|order.refund|coupon.create
  entity_type text NOT NULL,
  entity_id   text NOT NULL,
  before      jsonb,
  after       jsonb,
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs (actor_id, created_at DESC);

-- ============ ADMIN NOTE ============
CREATE TABLE IF NOT EXISTS order_notes (
  id          text PRIMARY KEY,
  order_id    text NOT NULL REFERENCES orders ON DELETE CASCADE,
  author_id   text NOT NULL REFERENCES users,
  author_email text NOT NULL DEFAULT '',
  body        text NOT NULL,
  is_internal boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_notes_order_idx ON order_notes (order_id, created_at);

-- Dashboard revenue query: only paid+ orders by placed day.
CREATE INDEX IF NOT EXISTS orders_placed_revenue_idx
  ON orders (placed_at)
  WHERE status IN ('paid', 'processing', 'shipped', 'delivered', 'partially_refunded', 'refunded');

-- Trigram search for admin order table (search by email/phone/number).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS orders_email_trgm_idx ON orders USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS orders_number_trgm_idx ON orders USING gin (number gin_trgm_ops);
