CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email citext NOT NULL UNIQUE,
  password_hash text,
  name text NOT NULL DEFAULT '',
  phone text,
  role text NOT NULL DEFAULT 'customer',
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  family_id text NOT NULL,
  parent_id text REFERENCES refresh_tokens,
  user_agent text,
  ip inet,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS refresh_tokens_family_id_idx ON refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS addresses (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
  recipient text NOT NULL,
  phone text NOT NULL,
  line1 text NOT NULL,
  ward text NOT NULL,
  district text NOT NULL,
  province text NOT NULL,
  note text,
  is_default boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS addresses_one_default_per_user_idx
  ON addresses (user_id)
  WHERE is_default AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS carts (
  id text PRIMARY KEY,
  user_id text REFERENCES users ON DELETE CASCADE,
  guest_token text UNIQUE,
  status text NOT NULL DEFAULT 'active',
  merged_into text REFERENCES carts,
  currency text NOT NULL DEFAULT 'VND',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (user_id IS NOT NULL OR guest_token IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS carts_one_active_per_user_idx
  ON carts (user_id)
  WHERE status = 'active' AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS carts_guest_token_idx
  ON carts (guest_token)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS cart_items (
  id text PRIMARY KEY,
  cart_id text NOT NULL REFERENCES carts ON DELETE CASCADE,
  variant_id text NOT NULL REFERENCES variants,
  quantity int NOT NULL CHECK (quantity > 0 AND quantity <= 99),
  unit_price_vnd bigint NOT NULL,
  product_name text NOT NULL,
  variant_label text NOT NULL,
  image_url text,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, variant_id)
);

CREATE INDEX IF NOT EXISTS cart_items_cart_id_idx ON cart_items (cart_id);
