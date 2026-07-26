import { validateCoupon, eligibleItems, type Coupon, type CouponError } from "./coupon.js";
import { allocate } from "./money.js";

export type PricingItem = {
  variantId: string;
  productId: string;
  collectionIds: string[];
  quantity: number;
  unitPriceVnd: number;
};

/**
 * Flat-rate shipping. Free above a threshold. Kept intentionally small —
 * weight/GHN-based shipping is Phase 3 backlog.
 */
export type ShippingRule = {
  flatVnd: number;
  freeThresholdVnd: number | null;
};

export const DEFAULT_SHIPPING_RULE: ShippingRule = {
  flatVnd: 30000,
  freeThresholdVnd: 500000
};

export type PricingInput = {
  items: PricingItem[];
  coupon: Coupon | null;
  couponPriorRedemptionsForUser?: number;
  shippingRule?: ShippingRule;
  now?: Date;
};

export type PricingLine = {
  variantId: string;
  quantity: number;
  unitPriceVnd: number;
  subtotalVnd: number;
  discountVnd: number;
  totalVnd: number;
};

export type PricingResult = {
  lines: PricingLine[];
  subtotalVnd: number;
  discountVnd: number;
  shippingVnd: number;
  totalVnd: number;
  couponApplied: boolean;
  couponError: CouponError | null;
};

export class PricingInvariantError extends Error {
  constructor(public readonly details: Record<string, unknown>) {
    super("Pricing invariant violated");
  }
}

/**
 * Deterministic pricing. The computation order is fixed:
 *   1. line_subtotal = unit_price * qty
 *   2. subtotal = Σ line_subtotal
 *   3. validate coupon
 *   4. total discount (percentage cap / fixed / free_shipping)
 *   5. allocate discount to lines via largest-remainder allocate()
 *   6. shipping from rule(subtotal - discount)
 *   7. total = subtotal - discount + shipping
 *   8. assert Σ line_total + shipping === total  (throws if broken)
 */
export function computePricing(input: PricingInput): PricingResult {
  const shippingRule = input.shippingRule ?? DEFAULT_SHIPPING_RULE;
  const now = input.now ?? new Date();

  // 1 + 2
  const lineSubtotals = input.items.map((item) => item.unitPriceVnd * item.quantity);
  const subtotalVnd = lineSubtotals.reduce((a, b) => a + b, 0);

  // 3 + 4
  let discountVnd = 0;
  let freeShipping = false;
  let couponApplied = false;
  let couponError: CouponError | null = null;

  if (input.coupon) {
    const check = validateCoupon(input.coupon, {
      subtotalVnd,
      items: input.items.map((item, i) => ({
        variantId: item.variantId,
        productId: item.productId,
        collectionIds: item.collectionIds,
        lineSubtotalVnd: lineSubtotals[i]
      })),
      now,
      priorRedemptionsForUser: input.couponPriorRedemptionsForUser ?? 0
    });

    if (check.ok) {
      couponApplied = true;
      const coupon = input.coupon;
      if (coupon.type === "free_shipping") {
        freeShipping = true;
      } else if (coupon.type === "percentage") {
        const raw = Math.floor((check.eligibleSubtotalVnd * coupon.value) / 100);
        discountVnd = coupon.maxDiscountVnd !== null ? Math.min(raw, coupon.maxDiscountVnd) : raw;
      } else {
        // fixed_amount
        discountVnd = Math.min(coupon.value, check.eligibleSubtotalVnd);
      }
    } else {
      couponError = check.error;
    }
  }

  // 5 — allocate the total discount across only the eligible lines.
  const eligibleVariantIds = new Set(
    input.coupon && couponApplied
      ? eligibleItems(
          input.coupon,
          input.items.map((item, i) => ({
            variantId: item.variantId,
            productId: item.productId,
            collectionIds: item.collectionIds,
            lineSubtotalVnd: lineSubtotals[i]
          }))
        ).map((item) => item.variantId)
      : []
  );

  const eligibleWeights = input.items.map((item, i) =>
    eligibleVariantIds.has(item.variantId) ? lineSubtotals[i] : 0
  );
  const lineDiscounts = allocate(discountVnd, eligibleWeights);

  const lines: PricingLine[] = input.items.map((item, i) => ({
    variantId: item.variantId,
    quantity: item.quantity,
    unitPriceVnd: item.unitPriceVnd,
    subtotalVnd: lineSubtotals[i],
    discountVnd: lineDiscounts[i],
    totalVnd: lineSubtotals[i] - lineDiscounts[i]
  }));

  // 6
  const netSubtotal = subtotalVnd - discountVnd;
  const shippingVnd = freeShipping
    ? 0
    : shippingRule.freeThresholdVnd !== null && netSubtotal >= shippingRule.freeThresholdVnd
      ? 0
      : shippingRule.flatVnd;

  // 7
  const totalVnd = subtotalVnd - discountVnd + shippingVnd;

  // 8 — invariant, enforced in production, not just tests.
  const lineTotalSum = lines.reduce((a, b) => a + b.totalVnd, 0);
  if (lineTotalSum + shippingVnd !== totalVnd) {
    throw new PricingInvariantError({ lineTotalSum, shippingVnd, totalVnd, subtotalVnd, discountVnd });
  }
  const lineDiscountSum = lines.reduce((a, b) => a + b.discountVnd, 0);
  if (lineDiscountSum !== discountVnd) {
    throw new PricingInvariantError({ lineDiscountSum, discountVnd });
  }

  return {
    lines,
    subtotalVnd,
    discountVnd,
    shippingVnd,
    totalVnd,
    couponApplied,
    couponError
  };
}
