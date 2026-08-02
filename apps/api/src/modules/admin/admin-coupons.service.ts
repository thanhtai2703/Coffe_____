import { Injectable } from "@nestjs/common";
import {
  couponBuilderSchema,
  describeCoupon,
  ErrorCode,
  normalizeCouponCode,
  type AuthUser,
  type CouponType
} from "@rangxay/contracts";
import type { Request } from "express";
import { sqlClient as sql } from "../../db/client.js";
import { DomainError } from "../../lib/domain-error.js";
import { id } from "../../lib/id.js";
import { AuditService } from "./audit.service.js";

@Injectable()
export class AdminCouponsService {
  constructor(private readonly audit: AuditService) {}

  async list() {
    const rows = await sql.unsafe<
      Array<{
        id: string;
        code: string;
        type: CouponType;
        value: number;
        min_subtotal_vnd: number;
        max_discount_vnd: number | null;
        usage_limit_total: number | null;
        usage_limit_per_user: number | null;
        used_count: number;
        ends_at: Date | null;
        is_active: boolean;
        total_discounted: number;
      }>
    >(
      `SELECT c.id, c.code, c.type, c.value::int, c.min_subtotal_vnd::int, c.max_discount_vnd::int,
              c.usage_limit_total, c.usage_limit_per_user, c.used_count, c.ends_at, c.is_active,
              COALESCE((SELECT SUM(amount_vnd) FROM coupon_redemptions cr WHERE cr.coupon_id = c.id), 0)::int AS total_discounted
       FROM coupons c ORDER BY c.starts_at DESC`
    );
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      type: row.type,
      value: row.value,
      usedCount: row.used_count,
      usageLimitTotal: row.usage_limit_total,
      totalDiscountedVnd: row.total_discounted,
      isActive: row.is_active,
      endsAt: row.ends_at?.toISOString() ?? null,
      description: describeCoupon({
        type: row.type,
        value: row.value,
        minSubtotalVnd: row.min_subtotal_vnd,
        maxDiscountVnd: row.max_discount_vnd,
        usageLimitTotal: row.usage_limit_total,
        usageLimitPerUser: row.usage_limit_per_user,
        endsAt: row.ends_at?.toISOString() ?? null
      })
    }));
  }

  async create(body: unknown, actor: AuthUser, request: Request) {
    const input = couponBuilderSchema.parse(body);
    const normalized = normalizeCouponCode(input.code);
    const existing = await sql.unsafe<Array<{ id: string }>>(
      `SELECT id FROM coupons WHERE code_normalized = $1 LIMIT 1`,
      [normalized]
    );
    if (existing.length > 0) {
      throw new DomainError(ErrorCode.CONFLICT, "Coupon code already exists", { code: input.code }, 409);
    }

    const couponId = id("cpn");
    await sql.unsafe(
      `INSERT INTO coupons (id, code, code_normalized, type, value, min_subtotal_vnd, max_discount_vnd, applies_to, usage_limit_total, usage_limit_per_user, starts_at, ends_at, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        couponId,
        input.code,
        normalized,
        input.type,
        input.value,
        input.minSubtotalVnd,
        input.maxDiscountVnd ?? null,
        input.appliesTo ? JSON.stringify(input.appliesTo) : null,
        input.usageLimitTotal ?? null,
        input.usageLimitPerUser ?? null,
        input.startsAt,
        input.endsAt ?? null,
        input.isActive
      ]
    );
    await this.audit.log({ actor, action: "coupon.create", entityType: "coupon", entityId: couponId, after: { code: input.code }, request });
    return { id: couponId };
  }

  async setActive(couponId: string, isActive: boolean, actor: AuthUser, request: Request) {
    await sql.unsafe(`UPDATE coupons SET is_active = $2 WHERE id = $1`, [couponId, isActive]);
    await this.audit.log({ actor, action: "coupon.update", entityType: "coupon", entityId: couponId, after: { isActive }, request });
    return { id: couponId, isActive };
  }
}
