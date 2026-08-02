import { Injectable } from "@nestjs/common";
import { sqlClient as sql } from "../../db/client.js";
import { SubscriptionCycleService } from "../subscription/subscription-cycle.service.js";
import { SubscriptionRepository } from "../subscription/subscription.repository.js";

@Injectable()
export class AdminSubscriptionsService {
  constructor(
    private readonly subs: SubscriptionRepository,
    private readonly cycles: SubscriptionCycleService
  ) {}

  async list() {
    return sql.unsafe<
      Array<{
        id: string;
        email: string;
        status: string;
        interval_unit: string;
        interval_count: number;
        next_billing_at: Date;
        current_cycle: number;
        mrr_vnd: number;
      }>
    >(
      `
      SELECT s.id, s.email, s.status, s.interval_unit, s.interval_count, s.next_billing_at, s.current_cycle,
        COALESCE((
          SELECT SUM(v.price_vnd - floor(v.price_vnd * s.discount_percent / 100.0)) * si.quantity
          FROM subscription_items si JOIN variants v ON v.id = si.variant_id
          WHERE si.subscription_id = s.id
        ), 0)::int AS mrr_vnd
      FROM subscriptions s
      ORDER BY s.created_at DESC
      `
    );
  }

  async detail(id: string) {
    const sub = await this.subs.findById(id);
    if (!sub) return null;
    return this.subs.toResponse(sub);
  }

  /** Admin manual retry of the current due cycle. */
  async retry(id: string) {
    const sub = await this.subs.findById(id);
    if (!sub) return { ok: false };
    const outcome = await this.cycles.processCycle(sub.id, sub.current_cycle + 1);
    return { ok: true, outcome };
  }

  /** MRR + active count + monthly churn for the dashboard. */
  async metrics(): Promise<{ mrrVnd: number; activeSubscriptions: number; churnRate: number }> {
    const rows = await sql.unsafe<Array<{ mrr: number; active: number }>>(
      `
      SELECT
        COALESCE(SUM(
          CASE WHEN s.status IN ('active','past_due') THEN (
            SELECT COALESCE(SUM((v.price_vnd - floor(v.price_vnd * s.discount_percent / 100.0)) * si.quantity), 0)
            FROM subscription_items si JOIN variants v ON v.id = si.variant_id
            WHERE si.subscription_id = s.id
          ) ELSE 0 END
        ), 0)::int AS mrr,
        COUNT(*) FILTER (WHERE s.status IN ('active','past_due'))::int AS active
      FROM subscriptions s
      `
    );
    const churnRows = await sql.unsafe<Array<{ cancelled: number; base: number }>>(
      `
      SELECT
        COUNT(*) FILTER (WHERE status = 'cancelled' AND cancelled_at > now() - interval '30 days')::int AS cancelled,
        COUNT(*) FILTER (WHERE created_at < now() - interval '30 days')::int AS base
      FROM subscriptions
      `
    );
    const m = rows[0] ?? { mrr: 0, active: 0 };
    const c = churnRows[0] ?? { cancelled: 0, base: 0 };
    return {
      mrrVnd: m.mrr,
      activeSubscriptions: m.active,
      churnRate: c.base > 0 ? Math.round((c.cancelled / c.base) * 1000) / 10 : 0
    };
  }
}
