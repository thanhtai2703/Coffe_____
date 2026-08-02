import type { OrderResponse } from "@rangxay/contracts";

export type AdminOrderDetail = OrderResponse & {
  notes: Array<{ id: string; authorEmail: string; body: string; isInternal: boolean; createdAt: string }>;
  fulfillments: Array<{ id: string; carrier: string; trackingCode: string | null; status: string; createdAt: string }>;
};

export type AdminProductRow = {
  id: string;
  slug: string;
  name: string;
  status: string;
  variant_count: number;
  created_at: string;
};

export type AdminBatchRow = {
  id: string;
  code: string;
  product_name: string;
  roast_date: string;
  best_before: string;
  status: string;
  allocated: number;
};

export type AdminSubscriptionRow = {
  id: string;
  email: string;
  status: string;
  interval_unit: string;
  interval_count: number;
  next_billing_at: string;
  current_cycle: number;
  mrr_vnd: number;
};

export type AdminCouponRow = {
  id: string;
  code: string;
  type: "percentage" | "fixed_amount" | "free_shipping";
  value: number;
  usedCount: number;
  usageLimitTotal: number | null;
  totalDiscountedVnd: number;
  isActive: boolean;
  endsAt: string | null;
  description: string;
};
