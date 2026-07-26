import { Injectable } from "@nestjs/common";
import type { Coupon, OrderEventResponse, OrderResponse, OrderStatus } from "@rangxay/contracts";
import type { TransactionSql } from "postgres";
import { sqlClient as sql } from "../../db/client.js";

export type OrderRow = {
  id: string;
  number: string;
  user_id: string | null;
  email: string;
  phone: string;
  status: OrderStatus;
  lookup_token: string;
  ship_recipient: string;
  ship_phone: string;
  ship_line1: string;
  ship_ward: string;
  ship_district: string;
  ship_province: string;
  ship_note: string | null;
  subtotal_vnd: number;
  discount_vnd: number;
  shipping_vnd: number;
  total_vnd: number;
  refunded_vnd: number;
  coupon_code: string | null;
  reserve_expires_at: Date | null;
  placed_at: Date | null;
  created_at: Date;
};

@Injectable()
export class OrderRepository {
  /** Race-free order number from a sequence, formatted RX-YYYY-000123. */
  async nextOrderNumber(tx: TransactionSql): Promise<string> {
    const rows = await tx.unsafe<Array<{ n: number }>>(`SELECT nextval('order_number_seq')::int AS n`);
    const seq = rows[0]?.n ?? 1;
    const year = new Date().getUTCFullYear();
    return `RX-${year}-${String(seq).padStart(6, "0")}`;
  }

  /** Current variant prices + product/collection context, for price re-check + pricing. */
  async loadVariantPricingContext(variantIds: string[]) {
    if (variantIds.length === 0) return new Map<string, VariantPricingContext>();
    const rows = await sql.unsafe<
      Array<{
        id: string;
        product_id: string;
        price_vnd: number;
        active: boolean;
        product_name: string;
        variant_label: string;
        image_url: string | null;
        collection_ids: string[];
      }>
    >(
      `
      SELECT
        v.id,
        v.product_id,
        v.price_vnd::int AS price_vnd,
        COALESCE(p.status = 'active' AND v.is_active, false) AS active,
        p.name AS product_name,
        COALESCE(labels.variant_label, v.sku) AS variant_label,
        image.url AS image_url,
        COALESCE(cols.ids, '{}') AS collection_ids
      FROM unnest($1::text[]) AS requested(id)
      JOIN variants v ON v.id = requested.id
      JOIN products p ON p.id = v.product_id
      LEFT JOIN LATERAL (
        SELECT string_agg(pov.value, ' · ' ORDER BY po.position ASC) AS variant_label
        FROM variant_option_values vov
        JOIN product_option_values pov ON pov.id = vov.option_value_id
        JOIN product_options po ON po.id = pov.option_id
        WHERE vov.variant_id = v.id
      ) labels ON true
      LEFT JOIN LATERAL (
        SELECT url FROM product_images
        WHERE product_id = p.id AND (variant_id = v.id OR variant_id IS NULL)
        ORDER BY CASE WHEN variant_id = v.id THEN 0 ELSE 1 END, position ASC
        LIMIT 1
      ) image ON true
      LEFT JOIN LATERAL (
        SELECT array_agg(collection_id) AS ids
        FROM collection_products WHERE product_id = p.id
      ) cols ON true
      `,
      [variantIds]
    );
    return new Map(
      rows.map((row) => [
        row.id,
        {
          variantId: row.id,
          productId: row.product_id,
          priceVnd: row.price_vnd,
          active: row.active,
          productName: row.product_name,
          variantLabel: row.variant_label,
          imageUrl: row.image_url,
          collectionIds: row.collection_ids
        } satisfies VariantPricingContext
      ])
    );
  }

  async findCouponByCode(code: string): Promise<Coupon | undefined> {
    const rows = await sql.unsafe<Array<CouponRow>>(
      `
      SELECT id, code, type, value::int AS value, min_subtotal_vnd::int AS min_subtotal_vnd,
             max_discount_vnd::int AS max_discount_vnd, applies_to, usage_limit_total,
             usage_limit_per_user, used_count, starts_at, ends_at, is_active
      FROM coupons WHERE code_normalized = $1 LIMIT 1
      `,
      [normalize(code)]
    );
    return rows[0] ? mapCoupon(rows[0]) : undefined;
  }

  async countPriorRedemptions(couponId: string, userId: string | null, email: string): Promise<number> {
    const rows = await sql.unsafe<Array<{ n: number }>>(
      `
      SELECT COUNT(*)::int AS n FROM coupon_redemptions
      WHERE coupon_id = $1 AND (user_id = $2 OR email = $3)
      `,
      [couponId, userId, email]
    );
    return rows[0]?.n ?? 0;
  }

  /** Atomic total-usage consume. rowCount 0 → coupon exhausted. */
  async consumeCouponUsage(tx: TransactionSql, couponId: string): Promise<boolean> {
    const rows = await tx.unsafe<Array<{ used_count: number }>>(
      `
      UPDATE coupons SET used_count = used_count + 1
      WHERE id = $1 AND (usage_limit_total IS NULL OR used_count < usage_limit_total)
      RETURNING used_count
      `,
      [couponId]
    );
    return rows.length > 0;
  }

  async insertOrder(tx: TransactionSql, order: InsertOrder): Promise<void> {
    await tx.unsafe(
      `
      INSERT INTO orders (
        id, number, user_id, cart_id, email, phone, status, lookup_token,
        ship_recipient, ship_phone, ship_line1, ship_ward, ship_district, ship_province, ship_note,
        subtotal_vnd, discount_vnd, shipping_vnd, total_vnd, coupon_code, reserve_expires_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, 'awaiting_payment', $7,
        $8, $9, $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20
      )
      `,
      [
        order.id, order.number, order.userId, order.cartId, order.email, order.phone, order.lookupToken,
        order.shipRecipient, order.shipPhone, order.shipLine1, order.shipWard, order.shipDistrict,
        order.shipProvince, order.shipNote, order.subtotalVnd, order.discountVnd, order.shippingVnd,
        order.totalVnd, order.couponCode, order.reserveExpiresAt
      ]
    );
  }

  async insertOrderItem(tx: TransactionSql, item: InsertOrderItem): Promise<void> {
    await tx.unsafe(
      `
      INSERT INTO order_items (
        id, order_id, variant_id, sku, product_name, variant_label, image_url,
        unit_price_vnd, quantity, line_subtotal_vnd, line_discount_vnd, line_total_vnd,
        batch_id, roast_date
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      `,
      [
        item.id, item.orderId, item.variantId, item.sku, item.productName, item.variantLabel,
        item.imageUrl, item.unitPriceVnd, item.quantity, item.lineSubtotalVnd, item.lineDiscountVnd,
        item.lineTotalVnd, item.batchId, item.roastDate
      ]
    );
  }

  async insertCouponRedemption(tx: TransactionSql, input: InsertRedemption): Promise<void> {
    await tx.unsafe(
      `
      INSERT INTO coupon_redemptions (id, coupon_id, order_id, user_id, email, amount_vnd)
      VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [input.id, input.couponId, input.orderId, input.userId, input.email, input.amountVnd]
    );
  }

  /** The ONLY way to write an order event. Append-only: never updated or deleted. */
  async appendEvent(
    tx: TransactionSql,
    input: {
      id?: never;
      orderId: string;
      type: string;
      fromStatus?: OrderStatus | null;
      toStatus?: OrderStatus | null;
      actorType: "customer" | "staff" | "system" | "webhook";
      actorId?: string | null;
      payload?: Record<string, unknown>;
    }
  ): Promise<void> {
    await tx.unsafe(
      `
      INSERT INTO order_events (order_id, type, from_status, to_status, actor_type, actor_id, payload)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        input.orderId,
        input.type,
        input.fromStatus ?? null,
        input.toStatus ?? null,
        input.actorType,
        input.actorId ?? null,
        JSON.stringify(input.payload ?? {})
      ]
    );
  }

  async markCartConverted(tx: TransactionSql, cartId: string): Promise<void> {
    await tx.unsafe(`UPDATE carts SET status = 'converted', updated_at = now() WHERE id = $1`, [cartId]);
  }

  async findById(orderId: string): Promise<OrderRow | undefined> {
    const rows = await sql.unsafe<OrderRow[]>(`${ORDER_SELECT} WHERE id = $1 LIMIT 1`, [orderId]);
    return rows[0];
  }

  async findByNumber(number: string): Promise<OrderRow | undefined> {
    const rows = await sql.unsafe<OrderRow[]>(`${ORDER_SELECT} WHERE number = $1 LIMIT 1`, [number]);
    return rows[0];
  }

  async listByUser(userId: string): Promise<OrderRow[]> {
    return sql.unsafe<OrderRow[]>(`${ORDER_SELECT} WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, [
      userId
    ]);
  }

  async loadItems(orderId: string) {
    return sql.unsafe<
      Array<{
        id: string;
        variant_id: string | null;
        sku: string;
        product_name: string;
        variant_label: string;
        image_url: string | null;
        unit_price_vnd: number;
        quantity: number;
        line_subtotal_vnd: number;
        line_discount_vnd: number;
        line_total_vnd: number;
        roast_date: string | null;
        refunded_qty: number;
      }>
    >(
      `
      SELECT id, variant_id, sku, product_name, variant_label, image_url,
             unit_price_vnd::int AS unit_price_vnd, quantity,
             line_subtotal_vnd::int AS line_subtotal_vnd,
             line_discount_vnd::int AS line_discount_vnd,
             line_total_vnd::int AS line_total_vnd,
             roast_date::text AS roast_date, refunded_qty
      FROM order_items WHERE order_id = $1 ORDER BY id ASC
      `,
      [orderId]
    );
  }

  async loadEvents(orderId: string): Promise<OrderEventResponse[]> {
    const rows = await sql.unsafe<
      Array<{
        id: number;
        type: string;
        from_status: string | null;
        to_status: string | null;
        actor_type: string;
        created_at: Date;
      }>
    >(
      `SELECT id, type, from_status, to_status, actor_type, created_at FROM order_events WHERE order_id = $1 ORDER BY id ASC`,
      [orderId]
    );
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      actorType: row.actor_type,
      createdAt: row.created_at.toISOString()
    }));
  }

  async toResponse(order: OrderRow, includeEvents: boolean): Promise<OrderResponse> {
    const items = await this.loadItems(order.id);
    const events = includeEvents ? await this.loadEvents(order.id) : undefined;
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      email: order.email,
      phone: order.phone,
      shipping: {
        recipient: order.ship_recipient,
        phone: order.ship_phone,
        line1: order.ship_line1,
        ward: order.ship_ward,
        district: order.ship_district,
        province: order.ship_province,
        note: order.ship_note
      },
      items: items.map((item) => ({
        id: item.id,
        variantId: item.variant_id,
        sku: item.sku,
        productName: item.product_name,
        variantLabel: item.variant_label,
        imageUrl: item.image_url,
        unitPriceVnd: item.unit_price_vnd,
        quantity: item.quantity,
        lineSubtotalVnd: item.line_subtotal_vnd,
        lineDiscountVnd: item.line_discount_vnd,
        lineTotalVnd: item.line_total_vnd,
        roastDate: item.roast_date,
        refundedQty: item.refunded_qty
      })),
      subtotalVnd: order.subtotal_vnd,
      discountVnd: order.discount_vnd,
      shippingVnd: order.shipping_vnd,
      totalVnd: order.total_vnd,
      refundedVnd: order.refunded_vnd,
      couponCode: order.coupon_code,
      reserveExpiresAt: order.reserve_expires_at?.toISOString() ?? null,
      placedAt: order.placed_at?.toISOString() ?? null,
      createdAt: order.created_at.toISOString(),
      ...(events ? { events } : {})
    };
  }
}

export type VariantPricingContext = {
  variantId: string;
  productId: string;
  priceVnd: number;
  active: boolean;
  productName: string;
  variantLabel: string;
  imageUrl: string | null;
  collectionIds: string[];
};

type InsertOrder = {
  id: string;
  number: string;
  userId: string | null;
  cartId: string | null;
  email: string;
  phone: string;
  lookupToken: string;
  shipRecipient: string;
  shipPhone: string;
  shipLine1: string;
  shipWard: string;
  shipDistrict: string;
  shipProvince: string;
  shipNote: string | null;
  subtotalVnd: number;
  discountVnd: number;
  shippingVnd: number;
  totalVnd: number;
  couponCode: string | null;
  reserveExpiresAt: Date;
};

type InsertOrderItem = {
  id: string;
  orderId: string;
  variantId: string;
  sku: string;
  productName: string;
  variantLabel: string;
  imageUrl: string | null;
  unitPriceVnd: number;
  quantity: number;
  lineSubtotalVnd: number;
  lineDiscountVnd: number;
  lineTotalVnd: number;
  batchId: string | null;
  roastDate: string | null;
};

type InsertRedemption = {
  id: string;
  couponId: string;
  orderId: string;
  userId: string | null;
  email: string;
  amountVnd: number;
};

type CouponRow = {
  id: string;
  code: string;
  type: Coupon["type"];
  value: number;
  min_subtotal_vnd: number;
  max_discount_vnd: number | null;
  applies_to: Coupon["appliesTo"];
  usage_limit_total: number | null;
  usage_limit_per_user: number | null;
  used_count: number;
  starts_at: Date;
  ends_at: Date | null;
  is_active: boolean;
};

const ORDER_SELECT = `
  SELECT id, number, user_id, email, phone, status, lookup_token,
         ship_recipient, ship_phone, ship_line1, ship_ward, ship_district, ship_province, ship_note,
         subtotal_vnd::int AS subtotal_vnd, discount_vnd::int AS discount_vnd,
         shipping_vnd::int AS shipping_vnd, total_vnd::int AS total_vnd,
         refunded_vnd::int AS refunded_vnd, coupon_code, reserve_expires_at, placed_at, created_at
  FROM orders
`;

function normalize(code: string) {
  return code.trim().toLowerCase();
}

function mapCoupon(row: CouponRow): Coupon {
  return {
    id: row.id,
    code: row.code,
    type: row.type,
    value: row.value,
    minSubtotalVnd: row.min_subtotal_vnd,
    maxDiscountVnd: row.max_discount_vnd,
    appliesTo: row.applies_to,
    usageLimitTotal: row.usage_limit_total,
    usageLimitPerUser: row.usage_limit_per_user,
    usedCount: row.used_count,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at?.toISOString() ?? null,
    isActive: row.is_active
  };
}
