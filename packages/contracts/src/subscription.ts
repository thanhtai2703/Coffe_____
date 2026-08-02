import { z } from "zod";

export type IntervalUnit = "week" | "month";
export type SubscriptionStatus = "active" | "paused" | "past_due" | "cancelled" | "expired";
export type CycleStatus = "scheduled" | "skipped" | "processing" | "succeeded" | "failed";

// The shop operates in Vietnam: UTC+7, no DST. A fixed offset is enough — no tz lib.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Compute the next billing instant (UTC), reckoned in Asia/Ho_Chi_Minh.
 *
 * - week: add interval_count * 7 days.
 * - month: add interval_count months, landing on anchor_day (1-28).
 *
 * anchor_day is constrained to 1-28 (DB CHECK + ADR 0008) so "the 31st in
 * February" never arises. The billing time-of-day is preserved from `from`.
 */
export function nextBillingDate(
  from: Date,
  unit: IntervalUnit,
  count: number,
  anchorDay?: number | null
): Date {
  const local = new Date(from.getTime() + VN_OFFSET_MS);

  if (unit === "week") {
    local.setUTCDate(local.getUTCDate() + count * 7);
    return new Date(local.getTime() - VN_OFFSET_MS);
  }

  // month
  const day = anchorDay ?? local.getUTCDate();
  // Move to the first, add the months, then set the anchor day (<=28, always valid).
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const next = new Date(
    Date.UTC(
      year,
      month + count,
      Math.min(day, 28),
      local.getUTCHours(),
      local.getUTCMinutes(),
      local.getUTCSeconds()
    )
  );
  return new Date(next.getTime() - VN_OFFSET_MS);
}

// ============ Dunning ============

/** Retry after 3, then 5, then 7 days; a 4th failure cancels. */
export const DUNNING_SCHEDULE_DAYS = [3, 5, 7] as const;

/**
 * Next retry instant given how many attempts have already failed.
 * Returns null when the dunning schedule is exhausted → cancel the subscription.
 * `attempts` is 1-based: after the 1st failure pass 1.
 */
export function nextRetryAt(attempts: number, now: Date): Date | null {
  const days = DUNNING_SCHEDULE_DAYS[attempts - 1];
  if (days === undefined) return null;
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isDunningExhausted(attempts: number): boolean {
  return attempts >= DUNNING_SCHEDULE_DAYS.length + 1;
}

/** Card-error → dunning branch. Drives which email template is used. */
export function dunningKind(failureCode: string | null | undefined): "update_card" | "expired_card" | "authentication" {
  if (failureCode === "expired_card") return "expired_card";
  if (failureCode === "authentication_required") return "authentication";
  return "update_card";
}

export function subscriptionUnitPrice(baseVnd: number, discountPercent: number): number {
  return baseVnd - Math.floor((baseVnd * discountPercent) / 100);
}

// ============ DTOs ============

export const createSubscriptionSchema = z.object({
  items: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1) })).min(1),
  intervalUnit: z.enum(["week", "month"]),
  intervalCount: z.number().int().min(1).max(12).default(1),
  anchorDay: z.number().int().min(1).max(28).nullable().optional(),
  shipping: z.object({
    recipient: z.string().min(1).max(120),
    phone: z.string().min(6).max(20),
    line1: z.string().min(1).max(200),
    ward: z.string().min(1).max(120),
    district: z.string().min(1).max(120),
    province: z.string().min(1).max(120)
  }),
  email: z.string().email()
});
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;

export const rescheduleSchema = z.object({
  nextBillingAt: z.string() // ISO; validated server-side (<=14 days, not past)
});
export type RescheduleInput = z.infer<typeof rescheduleSchema>;

export const changeItemsSchema = z.object({
  items: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1) })).min(1)
});
export type ChangeItemsInput = z.infer<typeof changeItemsSchema>;

export const cancelSubscriptionSchema = z.object({
  reason: z.string().max(500).optional()
});
export type CancelSubscriptionInput = z.infer<typeof cancelSubscriptionSchema>;

export type SubscriptionItemResponse = {
  id: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPriceVnd: number;
};

export type SubscriptionCycleResponse = {
  cycleNumber: number;
  scheduledAt: string;
  status: CycleStatus;
  orderNumber: string | null;
  processedAt: string | null;
};

export type SearchResult = {
  id: string;
  slug: string;
  name: string;
  origin: string | null;
  priceFromVnd: number;
  imageUrl: string | null;
};

export type SubscriptionResponse = {
  id: string;
  status: SubscriptionStatus;
  intervalUnit: IntervalUnit;
  intervalCount: number;
  anchorDay: number | null;
  nextBillingAt: string;
  currentCycle: number;
  discountPercent: number;
  failedAttempts: number;
  pausedUntil: string | null;
  shipping: {
    recipient: string;
    phone: string;
    line1: string;
    ward: string;
    district: string;
    province: string;
  };
  items: SubscriptionItemResponse[];
  estimatedTotalVnd: number;
  cycles: SubscriptionCycleResponse[];
};
