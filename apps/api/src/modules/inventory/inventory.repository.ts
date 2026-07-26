import { Injectable } from "@nestjs/common";
import { ErrorCode } from "@rangxay/contracts";
import type { Sql, TransactionSql } from "postgres";
import { sqlClient } from "../../db/client.js";
import { DomainError } from "../../lib/domain-error.js";
import { id } from "../../lib/id.js";

export type CreatedReservation = {
  id: string;
  variantId: string;
  batchId: string;
  quantity: number;
  roastDate: string;
};

/**
 * Pessimistic-lock reservation (see ADR 0003 / 0004).
 *
 * Correctness rules baked in here:
 *  1. Lock ALL allocations for the variant with a fixed ORDER BY (roast_date,
 *     id) so two concurrent transactions never lock in opposite order →
 *     no deadlock on a single variant.
 *  2. The caller MUST reserve variants sorted by variant_id ascending so a
 *     multi-item order never deadlocks against another multi-item order.
 *  3. FIFO by roast_date: oldest roast sells first.
 *  4. `available` is computed INSIDE the lock, so the number is trustworthy.
 */
@Injectable()
export class InventoryRepository {
  async reserve(
    tx: TransactionSql,
    input: { variantId: string; quantity: number; orderId: string; expiresAt: Date }
  ): Promise<CreatedReservation[]> {
    // 1. Lock every candidate allocation for this variant, fixed order.
    const allocs = await tx.unsafe<
      Array<{ id: string; batch_id: string; quantity: number; roast_date: string }>
    >(
      `
      SELECT ba.id, ba.batch_id, ba.quantity, b.roast_date
      FROM batch_allocations ba
      JOIN batches b ON b.id = ba.batch_id
      WHERE ba.variant_id = $1
        AND b.status IN ('planned', 'roasted')
      ORDER BY b.roast_date ASC, ba.id ASC
      FOR UPDATE OF ba
      `,
      [input.variantId]
    );

    let remaining = input.quantity;
    const created: CreatedReservation[] = [];

    for (const alloc of allocs) {
      if (remaining <= 0) break;

      // 2. Active usage for this allocation, computed under the lock.
      const usedRows = await tx.unsafe<Array<{ used: number }>>(
        `
        SELECT COALESCE(SUM(quantity), 0)::int AS used
        FROM inventory_reservations
        WHERE variant_id = $1
          AND batch_id = $2
          AND (
            status = 'committed'
            OR (status = 'held' AND expires_at > now())
          )
        `,
        [input.variantId, alloc.batch_id]
      );
      const used = usedRows[0]?.used ?? 0;
      const available = alloc.quantity - used;
      if (available <= 0) continue;

      const take = Math.min(available, remaining);
      const reservationId = id("rsv");
      await tx.unsafe(
        `
        INSERT INTO inventory_reservations
          (id, variant_id, batch_id, order_id, quantity, status, expires_at)
        VALUES ($1, $2, $3, $4, $5, 'held', $6)
        `,
        [reservationId, input.variantId, alloc.batch_id, input.orderId, take, input.expiresAt]
      );
      created.push({
        id: reservationId,
        variantId: input.variantId,
        batchId: alloc.batch_id,
        quantity: take,
        roastDate: alloc.roast_date
      });
      remaining -= take;
    }

    // 3. Not enough stock → throw so the whole order transaction rolls back
    //    and every lock is released. No partial reservation survives.
    if (remaining > 0) {
      throw new DomainError(
        ErrorCode.INSUFFICIENT_STOCK,
        "Not enough stock to fulfil this quantity",
        { variantId: input.variantId, requested: input.quantity, available: input.quantity - remaining },
        409
      );
    }

    return created;
  }

  /** held → committed for a paid order. Reservations no longer expire. */
  async commitForOrder(tx: TransactionSql, orderId: string): Promise<void> {
    await tx.unsafe(
      `
      UPDATE inventory_reservations
      SET status = 'committed', committed_at = now()
      WHERE order_id = $1 AND status = 'held'
      `,
      [orderId]
    );
  }

  /** Release all still-held reservations for an order (cancel / expire). */
  async releaseForOrder(tx: TransactionSql | Sql, orderId: string): Promise<void> {
    await tx.unsafe(
      `
      UPDATE inventory_reservations
      SET status = 'released', released_at = now()
      WHERE order_id = $1 AND status = 'held'
      `,
      [orderId]
    );
  }

  /**
   * Sweep expired held reservations. Returns the affected order ids so the
   * job can move any still-awaiting orders to 'expired'.
   */
  async releaseExpired(): Promise<Array<{ orderId: string; quantity: number }>> {
    const rows = await sqlClient.unsafe<Array<{ order_id: string; quantity: number }>>(
      `
      UPDATE inventory_reservations
      SET status = 'released', released_at = now()
      WHERE status = 'held' AND expires_at < now()
      RETURNING order_id, quantity
      `
    );
    return rows.map((r) => ({ orderId: r.order_id, quantity: r.quantity }));
  }

  /** Sum of active (held-unexpired + committed) reservation quantity. Test/ops helper. */
  async activeReservedQuantity(variantId: string): Promise<number> {
    const rows = await sqlClient.unsafe<Array<{ total: number }>>(
      `
      SELECT COALESCE(SUM(quantity), 0)::int AS total
      FROM inventory_reservations
      WHERE variant_id = $1
        AND (status = 'committed' OR (status = 'held' AND expires_at > now()))
      `,
      [variantId]
    );
    return rows[0]?.total ?? 0;
  }

  async availableForVariant(variantId: string): Promise<number> {
    const rows = await sqlClient.unsafe<Array<{ available: number }>>(
      `
      SELECT COALESCE(SUM(available), 0)::int AS available
      FROM variant_availability
      WHERE variant_id = $1
      `,
      [variantId]
    );
    return rows[0]?.available ?? 0;
  }
}
