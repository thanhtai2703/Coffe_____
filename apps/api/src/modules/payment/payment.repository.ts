import { Injectable } from "@nestjs/common";
import type { OrderStatus } from "@rangxay/contracts";
import type { TransactionSql } from "postgres";
import { sqlClient as sql } from "../../db/client.js";

export type LockedOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  total_vnd: number;
  refunded_vnd: number;
};

@Injectable()
export class PaymentRepository {
  async createPayment(input: {
    id: string;
    orderId: string;
    provider: string;
    providerRef: string;
    amountVnd: number;
  }): Promise<void> {
    await sql.unsafe(
      `
      INSERT INTO payments (id, order_id, provider, provider_ref, amount_vnd, status)
      VALUES ($1, $2, $3, $4, $5, 'pending')
      `,
      [input.id, input.orderId, input.provider, input.providerRef, input.amountVnd]
    );
  }

  /**
   * Record a raw webhook event. UNIQUE(provider, provider_event_id) makes this
   * the DB-level duplicate guard: a duplicate returns [] (already seen).
   */
  async recordEvent(input: {
    provider: string;
    providerEventId: string;
    type: string;
    payload: unknown;
    signatureOk: boolean;
  }): Promise<boolean> {
    const rows = await sql.unsafe<Array<{ id: number }>>(
      `
      INSERT INTO payment_events (provider, provider_event_id, type, payload, signature_ok)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (provider, provider_event_id) DO NOTHING
      RETURNING id
      `,
      [input.provider, input.providerEventId, input.type, JSON.stringify(input.payload), input.signatureOk]
    );
    return rows.length > 0;
  }

  async markEventProcessed(provider: string, eventId: string): Promise<void> {
    await sql.unsafe(
      `UPDATE payment_events SET processed_at = now(), process_error = NULL WHERE provider = $1 AND provider_event_id = $2`,
      [provider, eventId]
    );
  }

  async markEventError(provider: string, eventId: string, error: string): Promise<void> {
    await sql.unsafe(
      `UPDATE payment_events SET process_error = $3 WHERE provider = $1 AND provider_event_id = $2`,
      [provider, eventId, error]
    );
  }

  /** Lock the order row for update inside the webhook transaction. */
  async lockOrder(tx: TransactionSql, orderId: string): Promise<LockedOrder | undefined> {
    const rows = await tx.unsafe<LockedOrder[]>(
      `SELECT id, number, status, total_vnd::int AS total_vnd, refunded_vnd::int AS refunded_vnd
       FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );
    return rows[0];
  }

  async setOrderStatus(
    tx: TransactionSql,
    orderId: string,
    status: OrderStatus,
    opts: { placed?: boolean } = {}
  ): Promise<void> {
    await tx.unsafe(
      `UPDATE orders SET status = $2, updated_at = now()${opts.placed ? ", placed_at = now()" : ""} WHERE id = $1`,
      [orderId, status]
    );
  }

  async markPaymentSucceeded(
    tx: TransactionSql,
    input: { orderId: string; providerRef: string; method: string | null }
  ): Promise<void> {
    await tx.unsafe(
      `
      UPDATE payments
      SET status = 'succeeded', method = $2, provider_ref = $3, updated_at = now()
      WHERE order_id = $1 AND status IN ('created', 'pending')
      `,
      [input.orderId, input.method, input.providerRef]
    );
  }

  async markPaymentFailed(
    tx: TransactionSql,
    input: { orderId: string; failureCode: string | null; failureMessage: string | null }
  ): Promise<void> {
    await tx.unsafe(
      `
      UPDATE payments
      SET status = 'failed', failure_code = $2, failure_message = $3, updated_at = now()
      WHERE order_id = $1 AND status IN ('created', 'pending')
      `,
      [input.orderId, input.failureCode, input.failureMessage]
    );
  }

  async depleteBatchesForOrder(tx: TransactionSql, orderId: string): Promise<void> {
    // Mark any batch fully consumed (available <= 0) that this order touched.
    await tx.unsafe(
      `
      UPDATE batches SET status = 'depleted'
      WHERE id IN (
        SELECT DISTINCT r.batch_id FROM inventory_reservations r WHERE r.order_id = $1
      )
      AND status IN ('planned', 'roasted')
      AND id NOT IN (
        SELECT batch_id FROM variant_availability GROUP BY batch_id HAVING SUM(available) > 0
      )
      `,
      [orderId]
    );
  }

  async findPaymentForOrder(orderId: string) {
    const rows = await sql.unsafe<Array<{ id: string; provider_ref: string | null; amount_vnd: number }>>(
      `SELECT id, provider_ref, amount_vnd::int AS amount_vnd FROM payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [orderId]
    );
    return rows[0];
  }

  async insertRefund(
    tx: TransactionSql,
    input: {
      id: string;
      orderId: string;
      paymentId: string;
      providerRef: string | null;
      amountVnd: number;
      reason: string;
      createdBy: string | null;
    }
  ): Promise<void> {
    await tx.unsafe(
      `
      INSERT INTO refunds (id, order_id, payment_id, provider_ref, amount_vnd, reason, status, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, 'succeeded', $7)
      `,
      [input.id, input.orderId, input.paymentId, input.providerRef, input.amountVnd, input.reason, input.createdBy]
    );
  }

  async addRefundedAmount(tx: TransactionSql, orderId: string, amountVnd: number): Promise<void> {
    await tx.unsafe(`UPDATE orders SET refunded_vnd = refunded_vnd + $2, updated_at = now() WHERE id = $1`, [
      orderId,
      amountVnd
    ]);
  }

  /** Idempotent notification guard: returns true if this email was newly queued. */
  async recordSentEmail(orderId: string, type: string, emailId: string): Promise<boolean> {
    const rows = await sql.unsafe<Array<{ id: string }>>(
      `INSERT INTO sent_emails (id, order_id, type) VALUES ($1, $2, $3) ON CONFLICT (order_id, type) DO NOTHING RETURNING id`,
      [emailId, orderId, type]
    );
    return rows.length > 0;
  }
}
