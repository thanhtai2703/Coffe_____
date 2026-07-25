CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft',
  origin text,
  process text,
  roast_level text,
  variety text,
  altitude_m int,
  tasting_notes text[] NOT NULL DEFAULT '{}',
  seo_title text,
  seo_description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE INDEX IF NOT EXISTS products_active_status_idx ON products (status) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS products_tasting_notes_idx ON products USING gin (tasting_notes);

CREATE TABLE IF NOT EXISTS product_options (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES products ON DELETE CASCADE,
  name text NOT NULL,
  position int NOT NULL,
  UNIQUE (product_id, name)
);

CREATE TABLE IF NOT EXISTS product_option_values (
  id text PRIMARY KEY,
  option_id text NOT NULL REFERENCES product_options ON DELETE CASCADE,
  value text NOT NULL,
  position int NOT NULL,
  UNIQUE (option_id, value)
);

CREATE TABLE IF NOT EXISTS variants (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES products ON DELETE CASCADE,
  sku text NOT NULL UNIQUE,
  price_vnd bigint NOT NULL CHECK (price_vnd >= 0),
  compare_at_vnd bigint CHECK (compare_at_vnd IS NULL OR compare_at_vnd > price_vnd),
  weight_gram int NOT NULL,
  position int NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS variants_active_product_idx ON variants (product_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS variants_price_id_idx ON variants (price_vnd, id);
CREATE INDEX IF NOT EXISTS variants_created_id_idx ON variants (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS variant_option_values (
  variant_id text NOT NULL REFERENCES variants ON DELETE CASCADE,
  option_value_id text NOT NULL REFERENCES product_option_values ON DELETE CASCADE,
  PRIMARY KEY (variant_id, option_value_id)
);

CREATE TABLE IF NOT EXISTS batches (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  product_id text NOT NULL REFERENCES products,
  roast_date date NOT NULL,
  best_before date NOT NULL,
  status text NOT NULL DEFAULT 'planned',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (best_before > roast_date)
);

CREATE INDEX IF NOT EXISTS batches_product_roast_date_idx ON batches (product_id, roast_date DESC);

CREATE TABLE IF NOT EXISTS batch_allocations (
  id text PRIMARY KEY,
  batch_id text NOT NULL REFERENCES batches ON DELETE CASCADE,
  variant_id text NOT NULL REFERENCES variants,
  quantity int NOT NULL CHECK (quantity >= 0),
  UNIQUE (batch_id, variant_id)
);

CREATE INDEX IF NOT EXISTS batch_allocations_variant_idx ON batch_allocations (variant_id);

CREATE TABLE IF NOT EXISTS product_images (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES products ON DELETE CASCADE,
  variant_id text REFERENCES variants ON DELETE SET NULL,
  url text NOT NULL,
  alt text NOT NULL DEFAULT '',
  width int NOT NULL,
  height int NOT NULL,
  blur_hash text,
  position int NOT NULL
);

CREATE TABLE IF NOT EXISTS collections (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  rule jsonb,
  position int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS collection_products (
  collection_id text NOT NULL REFERENCES collections ON DELETE CASCADE,
  product_id text NOT NULL REFERENCES products ON DELETE CASCADE,
  position int NOT NULL,
  PRIMARY KEY (collection_id, product_id)
);

CREATE OR REPLACE VIEW variant_availability AS
SELECT
  ba.variant_id,
  ba.batch_id,
  ba.quantity AS allocated,
  0::int AS reserved,
  0::int AS sold,
  ba.quantity AS available
FROM batch_allocations ba;
