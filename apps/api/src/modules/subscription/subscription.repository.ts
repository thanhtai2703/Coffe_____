import { Injectable } from "@nestjs/common";
import type {
  IntervalUnit,
  SubscriptionResponse,
  SubscriptionStatus
} from "@rangxay/contracts";
import { subscriptionUnitPrice } from "@rangxay/contracts";
import type { Sql, TransactionSql } from "postgres";
import { sqlClient as sql } from "../../db/client.js";

export type SubscriptionRow = {
  id: string;
  user_id: string;
  status: SubscriptionStatus;
  interval_unit: IntervalUnit;
  interval_count: number;
  anchor_day: number | null;
  next_billing_at: Date;
  current_cycle: number;
  ship_recipient: string;
  ship_phone: string;
  ship_line1: string;
  ship_ward: string;
  ship_district: string;
  ship_province: string;
  email: string;
  payment_method_ref: string | null;
  discount_percent: number;
  failed_attempts: number;
  paused_until: Date | null;
};

@Injectable()
export class SubscriptionRepository {
  async insert(tx: TransactionSql, input: SubscriptionRow & { startedAt: Date }): Promise<void> {
    await tx.unsafe(
      `INSERT INTO subscriptions (
        id, user_id, status, interval_unit, interval_count, anchor_day, next_billing_at, current_cycle,
        ship_recipient, ship_phone, ship_line1, ship_ward, ship_district, ship_province, email,
        payment_method_ref, discount_percent
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        input.id, input.user_id, input.status, input.interval_unit, input.interval_count, input.anchor_day,
        input.next_billing_at, input.current_cycle, input.ship_recipient, input.ship_phone, input.ship_line1,
        input.ship_ward, input.ship_district, input.ship_province, input.email, input.payment_method_ref,
        input.discount_percent
      ]
    );
  }

  async insertItem(
    tx: TransactionSql,
    input: { id: string; subscriptionId: string; variantId: string; quantity: number }
  ): Promise<void> {
    await tx.unsafe(
      `INSERT INTO subscription_items (id, subscription_id, variant_id, quantity) VALUES ($1,$2,$3,$4)`,
      [input.id, input.subscriptionId, input.variantId, input.quantity]
    );
  }

  async appendEvent(
    runner: TransactionSql | Sql,
    input: { subscriptionId: string; type: string; actorType: string; payload?: Record<string, unknown> }
  ): Promise<void> {
    await runner.unsafe(
      `INSERT INTO subscription_events (subscription_id, type, actor_type, payload) VALUES ($1,$2,$3,$4)`,
      [input.subscriptionId, input.type, input.actorType, JSON.stringify(input.payload ?? {})]
    );
  }

  async findById(id: string): Promise<SubscriptionRow | undefined> {
    const rows = await sql.unsafe<SubscriptionRow[]>(`${SELECT} WHERE id = $1 LIMIT 1`, [id]);
    return rows[0];
  }

  async listByUser(userId: string): Promise<SubscriptionRow[]> {
    return sql.unsafe<SubscriptionRow[]>(`${SELECT} WHERE user_id = $1 ORDER BY created_at DESC`, [userId]);
  }

  /** Due subscriptions for the cron. Locked for update in the caller's tx if needed. */
  async listDue(now: Date, limit: number): Promise<SubscriptionRow[]> {
    return sql.unsafe<SubscriptionRow[]>(
      `${SELECT} WHERE status IN ('active','past_due') AND next_billing_at <= $1
        AND (paused_until IS NULL OR paused_until <= $1) ORDER BY next_billing_at ASC LIMIT $2`,
      [now, limit]
    );
  }

  async items(subscriptionId: string) {
    return sql.unsafe<Array<{ id: string; variant_id: string; quantity: number }>>(
      `SELECT id, variant_id, quantity FROM subscription_items WHERE subscription_id = $1`,
      [subscriptionId]
    );
  }

  async replaceItems(
    tx: TransactionSql,
    subscriptionId: string,
    items: Array<{ id: string; variantId: string; quantity: number }>
  ): Promise<void> {
    await tx.unsafe(`DELETE FROM subscription_items WHERE subscription_id = $1`, [subscriptionId]);
    for (const item of items) {
      await this.insertItem(tx, { id: item.id, subscriptionId, variantId: item.variantId, quantity: item.quantity });
    }
  }

  async setStatus(runner: TransactionSql | Sql, id: string, status: SubscriptionStatus, extra: Partial<{ pausedUntil: Date | null; cancelledAt: Date | null; cancelReason: string | null }> = {}): Promise<void> {
    await runner.unsafe(
      `UPDATE subscriptions SET status = $2,
         paused_until = COALESCE($3, paused_until),
         cancelled_at = COALESCE($4, cancelled_at),
         cancel_reason = COALESCE($5, cancel_reason)
       WHERE id = $1`,
      [id, status, extra.pausedUntil ?? null, extra.cancelledAt ?? null, extra.cancelReason ?? null]
    );
  }

  async setNextBilling(runner: TransactionSql | Sql, id: string, nextBillingAt: Date): Promise<void> {
    await runner.unsafe(`UPDATE subscriptions SET next_billing_at = $2 WHERE id = $1`, [id, nextBillingAt]);
  }

  async advanceCycle(runner: TransactionSql | Sql, id: string, cycle: number, nextBillingAt: Date): Promise<void> {
    await runner.unsafe(
      `UPDATE subscriptions SET current_cycle = $2, next_billing_at = $3, status = 'active', failed_attempts = 0, last_failure_at = NULL WHERE id = $1`,
      [id, cycle, nextBillingAt]
    );
  }

  async recordFailure(runner: TransactionSql | Sql, id: string, nextBillingAt: Date, attempts: number, now: Date): Promise<void> {
    await runner.unsafe(
      `UPDATE subscriptions SET status = 'past_due', failed_attempts = $2, last_failure_at = $3, next_billing_at = $4 WHERE id = $1`,
      [id, attempts, now, nextBillingAt]
    );
  }

  async setPaymentMethod(id: string, ref: string): Promise<void> {
    await sql.unsafe(`UPDATE subscriptions SET payment_method_ref = $2 WHERE id = $1`, [id, ref]);
  }

  // ----- cycles -----

  /** Idempotent cycle claim. Returns false if the (sub, cycle) already exists. */
  async claimCycle(
    runner: TransactionSql | Sql,
    input: { id: string; subscriptionId: string; cycleNumber: number; scheduledAt: Date }
  ): Promise<boolean> {
    const rows = await runner.unsafe<Array<{ id: string }>>(
      `INSERT INTO subscription_cycles (id, subscription_id, cycle_number, scheduled_at, status, attempt_count)
       VALUES ($1,$2,$3,$4,'processing',1)
       ON CONFLICT (subscription_id, cycle_number) DO NOTHING
       RETURNING id`,
      [input.id, input.subscriptionId, input.cycleNumber, input.scheduledAt]
    );
    return rows.length > 0;
  }

  async completeCycle(runner: TransactionSql | Sql, subscriptionId: string, cycleNumber: number, orderId: string): Promise<void> {
    await runner.unsafe(
      `UPDATE subscription_cycles SET status = 'succeeded', order_id = $3, processed_at = now() WHERE subscription_id = $1 AND cycle_number = $2`,
      [subscriptionId, cycleNumber, orderId]
    );
  }

  async failCycle(runner: TransactionSql | Sql, subscriptionId: string, cycleNumber: number, error: string): Promise<void> {
    await runner.unsafe(
      `UPDATE subscription_cycles SET status = 'failed', last_error = $3, processed_at = now(), attempt_count = attempt_count + 1 WHERE subscription_id = $1 AND cycle_number = $2`,
      [subscriptionId, cycleNumber, error]
    );
  }

  /** Record a skipped cycle (customer skip) without billing. */
  async skipCycle(runner: TransactionSql | Sql, input: { id: string; subscriptionId: string; cycleNumber: number; scheduledAt: Date }): Promise<boolean> {
    const rows = await runner.unsafe<Array<{ id: string }>>(
      `INSERT INTO subscription_cycles (id, subscription_id, cycle_number, scheduled_at, status, processed_at)
       VALUES ($1,$2,$3,$4,'skipped', now())
       ON CONFLICT (subscription_id, cycle_number) DO NOTHING RETURNING id`,
      [input.id, input.subscriptionId, input.cycleNumber, input.scheduledAt]
    );
    return rows.length > 0;
  }

  async cycles(subscriptionId: string) {
    return sql.unsafe<
      Array<{ cycle_number: number; scheduled_at: Date; status: string; order_number: string | null; processed_at: Date | null }>
    >(
      `SELECT c.cycle_number, c.scheduled_at, c.status, o.number AS order_number, c.processed_at
       FROM subscription_cycles c LEFT JOIN orders o ON o.id = c.order_id
       WHERE c.subscription_id = $1 ORDER BY c.cycle_number ASC`,
      [subscriptionId]
    );
  }

  async toResponse(row: SubscriptionRow): Promise<SubscriptionResponse> {
    const [itemRows, cycleRows] = await Promise.all([this.itemsDetailed(row.id), this.cycles(row.id)]);
    const items = itemRows.map((item) => ({
      id: item.id,
      variantId: item.variant_id,
      productName: item.product_name,
      variantLabel: item.variant_label,
      quantity: item.quantity,
      unitPriceVnd: subscriptionUnitPrice(item.price_vnd, row.discount_percent)
    }));
    return {
      id: row.id,
      status: row.status,
      intervalUnit: row.interval_unit,
      intervalCount: row.interval_count,
      anchorDay: row.anchor_day,
      nextBillingAt: row.next_billing_at.toISOString(),
      currentCycle: row.current_cycle,
      discountPercent: row.discount_percent,
      failedAttempts: row.failed_attempts,
      pausedUntil: row.paused_until?.toISOString() ?? null,
      shipping: {
        recipient: row.ship_recipient,
        phone: row.ship_phone,
        line1: row.ship_line1,
        ward: row.ship_ward,
        district: row.ship_district,
        province: row.ship_province
      },
      items,
      estimatedTotalVnd: items.reduce((sum, item) => sum + item.unitPriceVnd * item.quantity, 0),
      cycles: cycleRows.map((cycle) => ({
        cycleNumber: cycle.cycle_number,
        scheduledAt: cycle.scheduled_at.toISOString(),
        status: cycle.status as SubscriptionResponse["cycles"][number]["status"],
        orderNumber: cycle.order_number,
        processedAt: cycle.processed_at?.toISOString() ?? null
      }))
    };
  }

  private async itemsDetailed(subscriptionId: string) {
    return sql.unsafe<
      Array<{ id: string; variant_id: string; quantity: number; price_vnd: number; product_name: string; variant_label: string }>
    >(
      `SELECT si.id, si.variant_id, si.quantity, v.price_vnd::int AS price_vnd, p.name AS product_name,
              COALESCE((SELECT string_agg(pov.value, ' · ' ORDER BY po.position)
                        FROM variant_option_values vov
                        JOIN product_option_values pov ON pov.id = vov.option_value_id
                        JOIN product_options po ON po.id = pov.option_id
                        WHERE vov.variant_id = v.id), v.sku) AS variant_label
       FROM subscription_items si
       JOIN variants v ON v.id = si.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE si.subscription_id = $1`,
      [subscriptionId]
    );
  }
}

const SELECT = `
  SELECT id, user_id, status, interval_unit, interval_count, anchor_day, next_billing_at, current_cycle,
         ship_recipient, ship_phone, ship_line1, ship_ward, ship_district, ship_province, email,
         payment_method_ref, discount_percent, failed_attempts, paused_until
  FROM subscriptions
`;
