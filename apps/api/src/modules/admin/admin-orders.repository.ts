import { Injectable } from "@nestjs/common";
import type { AdminOrderFilters, AdminOrderRow, OrderStatus, Paginated } from "@rangxay/contracts";
import type { TransactionSql } from "postgres";
import { sqlClient as sql } from "../../db/client.js";

@Injectable()
export class AdminOrdersRepository {
  async list(filters: AdminOrderFilters): Promise<Paginated<AdminOrderRow>> {
    const params: unknown[] = [];
    const where: string[] = ["1 = 1"];

    if (filters.q) {
      params.push(`%${filters.q}%`);
      where.push(`(o.number ILIKE $${params.length} OR o.email ILIKE $${params.length} OR o.phone ILIKE $${params.length})`);
    }
    if (filters.status) {
      const statuses = filters.status.split(",").filter(Boolean);
      if (statuses.length) {
        params.push(statuses);
        where.push(`o.status = ANY($${params.length}::text[])`);
      }
    }

    const orderBy = mapSort(filters.sort);
    const offset = (filters.page - 1) * filters.pageSize;

    const totalRows = await sql.unsafe<Array<{ total: number }>>(
      `SELECT COUNT(*)::int AS total FROM orders o WHERE ${where.join(" AND ")}`,
      params as never[]
    );
    const total = totalRows[0]?.total ?? 0;

    params.push(filters.pageSize, offset);
    const rows = await sql.unsafe<
      Array<{
        id: string;
        number: string;
        email: string;
        phone: string;
        status: OrderStatus;
        total_vnd: number;
        refunded_vnd: number;
        fulfillment_status: AdminOrderRow["fulfillmentStatus"] | null;
        created_at: Date;
      }>
    >(
      `
      SELECT
        o.id, o.number, o.email, o.phone, o.status,
        o.total_vnd::int AS total_vnd, o.refunded_vnd::int AS refunded_vnd,
        (
          SELECT CASE
            WHEN bool_or(f.status = 'delivered') THEN 'delivered'
            WHEN bool_or(f.status = 'shipped') THEN 'shipped'
            ELSE 'unfulfilled'
          END
          FROM fulfillments f WHERE f.order_id = o.id
        ) AS fulfillment_status,
        o.created_at
      FROM orders o
      WHERE ${where.join(" AND ")}
      ORDER BY ${orderBy}
      LIMIT $${params.length - 1} OFFSET $${params.length}
      `,
      params as never[]
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        number: row.number,
        email: row.email,
        phone: row.phone,
        status: row.status,
        totalVnd: row.total_vnd,
        refundedVnd: row.refunded_vnd,
        fulfillmentStatus: row.fulfillment_status ?? "unfulfilled",
        createdAt: row.created_at.toISOString()
      })),
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize))
    };
  }

  async loadItemsForRefund(orderId: string) {
    return sql.unsafe<
      Array<{
        id: string;
        quantity: number;
        refunded_qty: number;
        line_total_vnd: number;
        variant_id: string | null;
      }>
    >(
      `SELECT id, quantity, refunded_qty, line_total_vnd::int AS line_total_vnd, variant_id
       FROM order_items WHERE order_id = $1 ORDER BY id ASC`,
      [orderId]
    );
  }

  async createFulfillment(
    tx: TransactionSql,
    input: {
      id: string;
      orderId: string;
      carrier: string;
      trackingCode: string | null;
      trackingUrl: string | null;
      createdBy: string;
      items: Array<{ orderItemId: string; quantity: number }>;
    }
  ): Promise<void> {
    await tx.unsafe(
      `INSERT INTO fulfillments (id, order_id, carrier, tracking_code, tracking_url, status, shipped_at, created_by)
       VALUES ($1, $2, $3, $4, $5, 'shipped', now(), $6)`,
      [input.id, input.orderId, input.carrier, input.trackingCode, input.trackingUrl, input.createdBy]
    );
    for (const item of input.items) {
      await tx.unsafe(
        `INSERT INTO fulfillment_items (fulfillment_id, order_item_id, quantity) VALUES ($1, $2, $3)`,
        [input.id, item.orderItemId, item.quantity]
      );
    }
  }

  async applyRefundLine(tx: TransactionSql, orderItemId: string, qty: number): Promise<void> {
    await tx.unsafe(`UPDATE order_items SET refunded_qty = refunded_qty + $2 WHERE id = $1`, [orderItemId, qty]);
  }

  async addRefundedAmount(tx: TransactionSql, orderId: string, amountVnd: number): Promise<void> {
    await tx.unsafe(`UPDATE orders SET refunded_vnd = refunded_vnd + $2, updated_at = now() WHERE id = $1`, [
      orderId,
      amountVnd
    ]);
  }

  async setStatus(tx: TransactionSql, orderId: string, status: OrderStatus): Promise<void> {
    await tx.unsafe(`UPDATE orders SET status = $2, updated_at = now() WHERE id = $1`, [orderId, status]);
  }

  /** Restock: turn committed/held reservations for this order back to released. */
  async restockOrder(tx: TransactionSql, orderId: string): Promise<void> {
    await tx.unsafe(
      `UPDATE inventory_reservations SET status = 'released', released_at = now()
       WHERE order_id = $1 AND status IN ('held', 'committed')`,
      [orderId]
    );
  }

  async insertNote(input: {
    id: string;
    orderId: string;
    authorId: string;
    authorEmail: string;
    body: string;
    isInternal: boolean;
  }): Promise<void> {
    await sql.unsafe(
      `INSERT INTO order_notes (id, order_id, author_id, author_email, body, is_internal)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [input.id, input.orderId, input.authorId, input.authorEmail, input.body, input.isInternal]
    );
  }

  async loadNotes(orderId: string) {
    return sql.unsafe<
      Array<{ id: string; author_email: string; body: string; is_internal: boolean; created_at: Date }>
    >(
      `SELECT id, author_email, body, is_internal, created_at FROM order_notes WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderId]
    );
  }

  async loadFulfillments(orderId: string) {
    return sql.unsafe<
      Array<{ id: string; carrier: string; tracking_code: string | null; status: string; created_at: Date }>
    >(
      `SELECT id, carrier, tracking_code, status, created_at FROM fulfillments WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderId]
    );
  }
}

function mapSort(sort: string): string {
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  const column =
    field === "total_vnd" ? "o.total_vnd" : field === "status" ? "o.status" : "o.created_at";
  return `${column} ${desc ? "DESC" : "ASC"}, o.id DESC`;
}
