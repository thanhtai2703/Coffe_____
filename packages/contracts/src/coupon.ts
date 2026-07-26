export type CouponType = "percentage" | "fixed_amount" | "free_shipping";

export type CouponAppliesTo = {
  collectionIds?: string[];
  productIds?: string[];
};

export type Coupon = {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  minSubtotalVnd: number;
  maxDiscountVnd: number | null;
  appliesTo: CouponAppliesTo | null;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  usedCount: number;
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
};

export type CouponContextItem = {
  variantId: string;
  productId: string;
  collectionIds: string[];
  lineSubtotalVnd: number;
};

export type CouponContext = {
  subtotalVnd: number;
  items: CouponContextItem[];
  now: Date;
  /** How many times this user (by id or email) has already redeemed. */
  priorRedemptionsForUser: number;
};

export type CouponError =
  | "not_active"
  | "not_started"
  | "expired"
  | "below_min_subtotal"
  | "usage_limit_total_reached"
  | "usage_limit_per_user_reached"
  | "no_matching_items";

export type CouponCheck =
  | { ok: true; eligibleSubtotalVnd: number }
  | { ok: false; error: CouponError };

export function normalizeCouponCode(code: string): string {
  return code.trim().toLowerCase();
}

/** Which items a coupon applies to. NULL appliesTo means the whole order. */
export function eligibleItems(coupon: Coupon, items: CouponContextItem[]): CouponContextItem[] {
  const rule = coupon.appliesTo;
  if (!rule || (!rule.collectionIds?.length && !rule.productIds?.length)) return items;

  const productIds = new Set(rule.productIds ?? []);
  const collectionIds = new Set(rule.collectionIds ?? []);
  return items.filter(
    (item) =>
      productIds.has(item.productId) ||
      item.collectionIds.some((id) => collectionIds.has(id))
  );
}

/**
 * Pure coupon validation. Does not consume usage — the caller enforces the
 * total-usage limit atomically via a conditional UPDATE inside the order
 * transaction. This checks everything knowable before that write.
 */
export function validateCoupon(coupon: Coupon, ctx: CouponContext): CouponCheck {
  if (!coupon.isActive) return { ok: false, error: "not_active" };

  const startsAt = new Date(coupon.startsAt);
  if (startsAt.getTime() > ctx.now.getTime()) return { ok: false, error: "not_started" };

  if (coupon.endsAt) {
    const endsAt = new Date(coupon.endsAt);
    if (endsAt.getTime() <= ctx.now.getTime()) return { ok: false, error: "expired" };
  }

  if (ctx.subtotalVnd < coupon.minSubtotalVnd) {
    return { ok: false, error: "below_min_subtotal" };
  }

  if (coupon.usageLimitTotal !== null && coupon.usedCount >= coupon.usageLimitTotal) {
    return { ok: false, error: "usage_limit_total_reached" };
  }

  if (
    coupon.usageLimitPerUser !== null &&
    ctx.priorRedemptionsForUser >= coupon.usageLimitPerUser
  ) {
    return { ok: false, error: "usage_limit_per_user_reached" };
  }

  const eligible = eligibleItems(coupon, ctx.items);
  if (eligible.length === 0) return { ok: false, error: "no_matching_items" };

  const eligibleSubtotalVnd = eligible.reduce((sum, item) => sum + item.lineSubtotalVnd, 0);
  return { ok: true, eligibleSubtotalVnd };
}
