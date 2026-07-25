import { Injectable } from "@nestjs/common";
import type { CartItemSnapshot, CartResponse, VariantCartState } from "@rangxay/contracts";
import { cartItemAvailability } from "@rangxay/contracts";
import { sqlClient as sql } from "../../db/client.js";

export type CartRow = {
  id: string;
  user_id: string | null;
  guest_token: string | null;
  status: "active" | "merged" | "converted" | "abandoned";
  currency: "VND";
  expires_at: Date;
};

export type VariantSnapshot = {
  id: string;
  price_vnd: number;
  product_name: string;
  variant_label: string;
  image_url: string | null;
  active: boolean;
  available: number;
};

type CartItemReadRow = {
  id: string;
  variant_id: string;
  quantity: number;
  snapshot_price_vnd: number;
  product_name: string;
  variant_label: string;
  image_url: string | null;
  current_price_vnd: number | null;
  active: boolean;
  available: number;
};

@Injectable()
export class CartRepository {
  async findActiveCartByGuestToken(guestToken: string) {
    const rows = await sql.unsafe<CartRow[]>(
      `
      SELECT id, user_id, guest_token, status, currency, expires_at
      FROM carts
      WHERE guest_token = $1 AND status = 'active' AND expires_at > now()
      LIMIT 1
      `,
      [guestToken]
    );
    return rows[0];
  }

  async findActiveCartByUserId(userId: string) {
    const rows = await sql.unsafe<CartRow[]>(
      `
      SELECT id, user_id, guest_token, status, currency, expires_at
      FROM carts
      WHERE user_id = $1 AND status = 'active' AND expires_at > now()
      LIMIT 1
      `,
      [userId]
    );
    return rows[0];
  }

  async createGuestCart(input: { id: string; guestToken: string; expiresAt: Date }) {
    const rows = await sql.unsafe<CartRow[]>(
      `
      INSERT INTO carts (id, guest_token, expires_at)
      VALUES ($1, $2, $3)
      RETURNING id, user_id, guest_token, status, currency, expires_at
      `,
      [input.id, input.guestToken, input.expiresAt]
    );
    return rows[0];
  }

  async createUserCart(input: { id: string; userId: string; expiresAt: Date }) {
    const rows = await sql.unsafe<CartRow[]>(
      `
      INSERT INTO carts (id, user_id, expires_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (user_id) WHERE status = 'active' AND user_id IS NOT NULL
      DO UPDATE SET updated_at = now()
      RETURNING id, user_id, guest_token, status, currency, expires_at
      `,
      [input.id, input.userId, input.expiresAt]
    );
    return rows[0];
  }

  async attachGuestCartToUser(input: { cartId: string; userId: string; expiresAt: Date }) {
    const rows = await sql.unsafe<CartRow[]>(
      `
      UPDATE carts
      SET user_id = $2,
          guest_token = NULL,
          expires_at = $3,
          updated_at = now()
      WHERE id = $1
      RETURNING id, user_id, guest_token, status, currency, expires_at
      `,
      [input.cartId, input.userId, input.expiresAt]
    );
    return rows[0];
  }

  async getVariantSnapshot(variantId: string) {
    const rows = await sql.unsafe<VariantSnapshot[]>(
      `
      SELECT
        v.id,
        v.price_vnd::int,
        p.name AS product_name,
        COALESCE(labels.variant_label, v.sku) AS variant_label,
        image.url AS image_url,
        (p.status = 'active' AND v.is_active) AS active,
        COALESCE(availability.available, 0)::int AS available
      FROM variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN LATERAL (
        SELECT string_agg(pov.value, ' · ' ORDER BY po.position ASC) AS variant_label
        FROM variant_option_values vov
        JOIN product_option_values pov ON pov.id = vov.option_value_id
        JOIN product_options po ON po.id = pov.option_id
        WHERE vov.variant_id = v.id
      ) labels ON true
      LEFT JOIN LATERAL (
        SELECT SUM(available)::int AS available
        FROM variant_availability
        WHERE variant_id = v.id
      ) availability ON true
      LEFT JOIN LATERAL (
        SELECT url
        FROM product_images
        WHERE product_id = p.id AND (variant_id = v.id OR variant_id IS NULL)
        ORDER BY CASE WHEN variant_id = v.id THEN 0 ELSE 1 END, position ASC
        LIMIT 1
      ) image ON true
      WHERE v.id = $1
      LIMIT 1
      `,
      [variantId]
    );
    return rows[0];
  }

  async getCartItems(cartId: string) {
    const rows = await sql.unsafe<CartItemReadRow[]>(
      `
      SELECT
        ci.id,
        ci.variant_id,
        ci.quantity,
        ci.unit_price_vnd::int AS snapshot_price_vnd,
        ci.product_name,
        ci.variant_label,
        ci.image_url,
        v.price_vnd::int AS current_price_vnd,
        COALESCE(p.status = 'active' AND v.is_active, false) AS active,
        COALESCE(availability.available, 0)::int AS available
      FROM cart_items ci
      LEFT JOIN variants v ON v.id = ci.variant_id
      LEFT JOIN products p ON p.id = v.product_id
      LEFT JOIN LATERAL (
        SELECT SUM(available)::int AS available
        FROM variant_availability
        WHERE variant_id = ci.variant_id
      ) availability ON true
      WHERE ci.cart_id = $1
      ORDER BY ci.added_at ASC
      `,
      [cartId]
    );
    return rows;
  }

  async getCartResponse(cart: CartRow): Promise<CartResponse> {
    const rows = await this.getCartItems(cart.id);
    const items = rows.map((row) => {
      const unitPriceVnd = row.current_price_vnd ?? row.snapshot_price_vnd;
      return {
        id: row.id,
        variantId: row.variant_id,
        quantity: row.quantity,
        unitPriceVnd,
        snapshotPriceVnd: row.snapshot_price_vnd,
        priceChanged: unitPriceVnd !== row.snapshot_price_vnd,
        availability: cartItemAvailability(row.quantity, row.available, row.active),
        maxQuantity: row.active ? row.available : 0,
        productName: row.product_name,
        variantLabel: row.variant_label,
        imageUrl: row.image_url
      };
    });

    return {
      id: cart.id,
      status: cart.status,
      currency: cart.currency,
      expiresAt: cart.expires_at.toISOString(),
      items,
      itemCount: items.reduce((total, item) => total + item.quantity, 0),
      subtotalVnd: items.reduce((total, item) => total + item.unitPriceVnd * item.quantity, 0)
    };
  }

  async getSnapshots(cartId: string): Promise<CartItemSnapshot[]> {
    const rows = await sql.unsafe<
      Array<{
        id: string;
        variant_id: string;
        quantity: number;
        snapshot_price_vnd: number;
        product_name: string;
        variant_label: string;
        image_url: string | null;
        added_at: Date;
      }>
    >(
      `
      SELECT
        id,
        variant_id,
        quantity,
        unit_price_vnd::int AS snapshot_price_vnd,
        product_name,
        variant_label,
        image_url,
        added_at
      FROM cart_items
      WHERE cart_id = $1
      ORDER BY added_at ASC
      `,
      [cartId]
    );

    return rows.map((row) => ({
      id: row.id,
      variantId: row.variant_id,
      quantity: row.quantity,
      snapshotPriceVnd: row.snapshot_price_vnd,
      productName: row.product_name,
      variantLabel: row.variant_label,
      imageUrl: row.image_url,
      addedAt: row.added_at.toISOString()
    }));
  }

  async getVariantStates(variantIds: string[]) {
    if (variantIds.length === 0) return new Map<string, VariantCartState>();
    const rows = await sql.unsafe<
      Array<{
        id: string;
        exists: boolean;
        active: boolean;
        available: number;
        price_vnd: number;
      }>
    >(
      `
      SELECT
        requested.id,
        (v.id IS NOT NULL) AS exists,
        COALESCE(p.status = 'active' AND v.is_active, false) AS active,
        COALESCE(availability.available, 0)::int AS available,
        COALESCE(v.price_vnd, 0)::int AS price_vnd
      FROM unnest($1::text[]) AS requested(id)
      LEFT JOIN variants v ON v.id = requested.id
      LEFT JOIN products p ON p.id = v.product_id
      LEFT JOIN LATERAL (
        SELECT SUM(available)::int AS available
        FROM variant_availability
        WHERE variant_id = requested.id
      ) availability ON true
      `,
      [variantIds]
    );
    return new Map(
      rows.map((row) => [
        row.id,
        {
          exists: row.exists,
          active: row.active,
          available: row.available,
          priceVnd: row.price_vnd
        }
      ])
    );
  }

  async addItem(input: {
    cartId: string;
    itemId: string;
    variantId: string;
    quantity: number;
    snapshot: VariantSnapshot;
  }) {
    const existing = await sql.unsafe<Array<{ quantity: number }>>(
      `SELECT quantity FROM cart_items WHERE cart_id = $1 AND variant_id = $2 LIMIT 1`,
      [input.cartId, input.variantId]
    );
    const nextQuantity = Math.min((existing[0]?.quantity ?? 0) + input.quantity, 99);

    await sql.unsafe(
      `
      INSERT INTO cart_items (
        id,
        cart_id,
        variant_id,
        quantity,
        unit_price_vnd,
        product_name,
        variant_label,
        image_url
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (cart_id, variant_id)
      DO UPDATE SET quantity = $4,
                    added_at = now()
      `,
      [
        input.itemId,
        input.cartId,
        input.variantId,
        nextQuantity,
        input.snapshot.price_vnd,
        input.snapshot.product_name,
        input.snapshot.variant_label,
        input.snapshot.image_url
      ]
    );
    return nextQuantity;
  }

  async updateItemQuantity(input: { cartId: string; itemId: string; quantity: number }) {
    if (input.quantity === 0) {
      await sql.unsafe(`DELETE FROM cart_items WHERE cart_id = $1 AND id = $2`, [input.cartId, input.itemId]);
      return;
    }

    await sql.unsafe(
      `
      UPDATE cart_items
      SET quantity = $3
      WHERE cart_id = $1 AND id = $2
      `,
      [input.cartId, input.itemId, input.quantity]
    );
  }

  async findCartItem(cartId: string, itemId: string) {
    const rows = await sql.unsafe<CartItemReadRow[]>(
      `
      SELECT
        ci.id,
        ci.variant_id,
        ci.quantity,
        ci.unit_price_vnd::int AS snapshot_price_vnd,
        ci.product_name,
        ci.variant_label,
        ci.image_url,
        v.price_vnd::int AS current_price_vnd,
        COALESCE(p.status = 'active' AND v.is_active, false) AS active,
        COALESCE(availability.available, 0)::int AS available
      FROM cart_items ci
      LEFT JOIN variants v ON v.id = ci.variant_id
      LEFT JOIN products p ON p.id = v.product_id
      LEFT JOIN LATERAL (
        SELECT SUM(available)::int AS available
        FROM variant_availability
        WHERE variant_id = ci.variant_id
      ) availability ON true
      WHERE ci.cart_id = $1 AND ci.id = $2
      LIMIT 1
      `,
      [cartId, itemId]
    );
    return rows[0];
  }

  async deleteItem(cartId: string, itemId: string) {
    await sql.unsafe(`DELETE FROM cart_items WHERE cart_id = $1 AND id = $2`, [cartId, itemId]);
  }

  async clearCart(cartId: string) {
    await sql.unsafe(`DELETE FROM cart_items WHERE cart_id = $1`, [cartId]);
  }

  async mergeIntoUserCart(input: { guestCartId: string; userCartId: string; items: CartItemSnapshot[] }) {
    await sql.begin(async (tx) => {
      await tx`DELETE FROM cart_items WHERE cart_id IN (${input.guestCartId}, ${input.userCartId})`;

      for (const item of input.items) {
        await tx`
          INSERT INTO cart_items (
            id,
            cart_id,
            variant_id,
            quantity,
            unit_price_vnd,
            product_name,
            variant_label,
            image_url,
            added_at
          )
          VALUES (
            ${item.id},
            ${input.userCartId},
            ${item.variantId},
            ${item.quantity},
            ${item.snapshotPriceVnd},
            ${item.productName},
            ${item.variantLabel},
            ${item.imageUrl ?? null},
            ${item.addedAt ? new Date(item.addedAt) : new Date()}
          )
        `;
      }

      await tx`
        UPDATE carts
        SET status = 'merged',
            merged_into = ${input.userCartId},
            updated_at = now()
        WHERE id = ${input.guestCartId}
      `;
      await tx`
        UPDATE carts
        SET updated_at = now()
        WHERE id = ${input.userCartId}
      `;
    });
  }
}
