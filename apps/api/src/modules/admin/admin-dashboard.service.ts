import { Injectable } from "@nestjs/common";
import type { DashboardStats } from "@rangxay/contracts";
import { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { sqlClient as sql } from "../../db/client.js";

const CACHE_KEY = "rangxay:dashboard";
const CACHE_TTL_SECONDS = 300; // 5 minutes

const PAID_STATUSES = ["paid", "processing", "shipped", "delivered", "partially_refunded", "refunded"];

@Injectable()
export class AdminDashboardService {
  private readonly redis: Redis;

  constructor() {
    this.redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
    this.redis.connect().catch(() => undefined);
  }

  async stats(): Promise<DashboardStats> {
    const cached = await this.readCache();
    if (cached) return cached;

    const paidList = `'{${PAID_STATUSES.join(",")}}'::text[]`;
    const paid = `status = ANY(${paidList})`;

    // Revenue = (total - refunded) for paid+ orders placed in the last 30 days.
    const summary = await sql.unsafe<
      Array<{ revenue: number; orders: number; pending: number; cancelled: number; total_all: number }>
    >(
      `
      SELECT
        COALESCE(SUM(total_vnd - refunded_vnd) FILTER (WHERE ${paid} AND placed_at > now() - interval '30 days'), 0)::int AS revenue,
        COUNT(*) FILTER (WHERE ${paid} AND placed_at > now() - interval '30 days')::int AS orders,
        COUNT(*) FILTER (WHERE status IN ('paid', 'processing'))::int AS pending,
        COUNT(*) FILTER (WHERE status = 'cancelled' AND created_at > now() - interval '30 days')::int AS cancelled,
        COUNT(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS total_all
      FROM orders
      `
    );
    const s = summary[0] ?? { revenue: 0, orders: 0, pending: 0, cancelled: 0, total_all: 0 };

    const lowStock = await sql.unsafe<Array<{ n: number }>>(
      `SELECT COUNT(*)::int AS n FROM variant_availability WHERE available > 0 AND available <= 3`
    );

    const byDay = await sql.unsafe<Array<{ day: string; revenue: number }>>(
      `
      SELECT to_char(date_trunc('day', placed_at), 'YYYY-MM-DD') AS day,
             COALESCE(SUM(total_vnd - refunded_vnd), 0)::int AS revenue
      FROM orders
      WHERE ${paid} AND placed_at > now() - interval '30 days'
      GROUP BY 1 ORDER BY 1
      `
    );

    const subMetrics = await sql.unsafe<Array<{ mrr: number; active: number; cancelled: number; base: number }>>(
      `
      SELECT
        COALESCE(SUM(CASE WHEN s.status IN ('active','past_due') THEN (
          SELECT COALESCE(SUM((v.price_vnd - floor(v.price_vnd * s.discount_percent / 100.0)) * si.quantity), 0)
          FROM subscription_items si JOIN variants v ON v.id = si.variant_id
          WHERE si.subscription_id = s.id
        ) ELSE 0 END), 0)::int AS mrr,
        COUNT(*) FILTER (WHERE s.status IN ('active','past_due'))::int AS active,
        COUNT(*) FILTER (WHERE s.status = 'cancelled' AND s.cancelled_at > now() - interval '30 days')::int AS cancelled,
        COUNT(*) FILTER (WHERE s.created_at < now() - interval '30 days')::int AS base
      FROM subscriptions s
      `
    );
    const sm = subMetrics[0] ?? { mrr: 0, active: 0, cancelled: 0, base: 0 };

    const top = await sql.unsafe<Array<{ product_name: string; units: number; revenue: number }>>(
      `
      SELECT oi.product_name, SUM(oi.quantity)::int AS units, SUM(oi.line_total_vnd)::int AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.status = ANY(${paidList}) AND o.placed_at > now() - interval '30 days'
      GROUP BY oi.product_name ORDER BY units DESC LIMIT 5
      `
    );

    const stats: DashboardStats = {
      revenue30dVnd: s.revenue,
      orders30d: s.orders,
      aovVnd: s.orders > 0 ? Math.round(s.revenue / s.orders) : 0,
      pendingOrders: s.pending,
      lowStockVariants: lowStock[0]?.n ?? 0,
      cancelRate: s.total_all > 0 ? Math.round((s.cancelled / s.total_all) * 1000) / 10 : 0,
      revenueByDay: byDay.map((r) => ({ day: r.day, revenueVnd: r.revenue })),
      topProducts: top.map((r) => ({ productName: r.product_name, unitsSold: r.units, revenueVnd: r.revenue })),
      mrrVnd: sm.mrr,
      activeSubscriptions: sm.active,
      subscriptionChurnRate: sm.base > 0 ? Math.round((sm.cancelled / sm.base) * 1000) / 10 : 0
    };

    await this.writeCache(stats);
    return stats;
  }

  private async readCache(): Promise<DashboardStats | null> {
    try {
      const raw = await this.redis.get(CACHE_KEY);
      return raw ? (JSON.parse(raw) as DashboardStats) : null;
    } catch {
      return null;
    }
  }

  private async writeCache(stats: DashboardStats): Promise<void> {
    try {
      await this.redis.set(CACHE_KEY, JSON.stringify(stats), "EX", CACHE_TTL_SECONDS);
    } catch {
      /* cache is best-effort */
    }
  }
}
