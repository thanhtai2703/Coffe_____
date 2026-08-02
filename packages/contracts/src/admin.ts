import { z } from "zod";
import { allocate } from "./money.js";
import type { CouponType } from "./coupon.js";
import type { OrderStatus } from "./order.js";

// ============ Permissions ============

export type Permission =
  | "orders.view"
  | "orders.fulfill"
  | "orders.refund"
  | "orders.cancel"
  | "products.edit"
  | "products.price"
  | "batches.edit"
  | "coupons.edit"
  | "staff.manage"
  | "audit.view"
  | "dashboard.view";

const STAFF_PERMISSIONS: Permission[] = [
  "orders.view",
  "orders.fulfill",
  "orders.cancel",
  "products.edit",
  "batches.edit",
  "coupons.edit",
  "dashboard.view"
];

const OWNER_PERMISSIONS: Permission[] = [
  ...STAFF_PERMISSIONS,
  "orders.refund",
  "products.price",
  "staff.manage",
  "audit.view"
];

export function permissionsFor(role: "customer" | "staff" | "owner"): Permission[] {
  if (role === "owner") return OWNER_PERMISSIONS;
  if (role === "staff") return STAFF_PERMISSIONS;
  return [];
}

export function hasPermission(role: "customer" | "staff" | "owner", permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}

// ============ Slug / SKU generation (pure) ============

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Ensure uniqueness against a set of taken slugs by appending -2, -3, ... */
export function uniqueSlug(base: string, taken: Set<string>): string {
  const slug = slugify(base) || "san-pham";
  if (!taken.has(slug)) return slug;
  let n = 2;
  while (taken.has(`${slug}-${n}`)) n++;
  return `${slug}-${n}`;
}

/** SKU from a product code + option values, e.g. CD + [250g, Phin] -> CD-250-PH. */
export function generateSku(productCode: string, optionValues: string[]): string {
  const parts = optionValues.map((value) => {
    const digits = value.match(/\d+/)?.[0];
    if (digits) return digits;
    return value
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z]/g, "")
      .slice(0, 2)
      .toUpperCase();
  });
  return [productCode.toUpperCase(), ...parts].join("-");
}

// ============ Partial refund math (pure) ============

export type RefundLineInput = {
  orderItemId: string;
  lineTotalVnd: number;
  quantity: number;
  alreadyRefundedQty: number;
  refundQty: number;
};

export type RefundLineResult = {
  orderItemId: string;
  refundQty: number;
  amountVnd: number;
};

export type RefundComputation =
  | { ok: true; lines: RefundLineResult[]; itemsAmountVnd: number }
  | { ok: false; error: "over_quantity" | "nothing_to_refund" };

/**
 * Compute per-line refund amounts. A line's total is split across its units
 * with allocate() (never float division), so refunding 1 of 2 units of a line
 * whose total is an odd number is still exact to the đồng.
 */
export function computeRefund(lines: RefundLineInput[]): RefundComputation {
  const results: RefundLineResult[] = [];
  let itemsAmountVnd = 0;
  let anything = false;

  for (const line of lines) {
    if (line.refundQty < 0 || line.refundQty > line.quantity - line.alreadyRefundedQty) {
      return { ok: false, error: "over_quantity" };
    }
    if (line.refundQty === 0) continue;
    anything = true;

    // Split the whole line total across all its units, then take the slice for
    // the units being refunded (highest-value remainders first, deterministic).
    const perUnit = allocate(line.lineTotalVnd, new Array(line.quantity).fill(1));
    const amount = perUnit.slice(0, line.refundQty).reduce((a, b) => a + b, 0);
    results.push({ orderItemId: line.orderItemId, refundQty: line.refundQty, amountVnd: amount });
    itemsAmountVnd += amount;
  }

  if (!anything) return { ok: false, error: "nothing_to_refund" };
  return { ok: true, lines: results, itemsAmountVnd };
}

// ============ Shipping rule (tiered, pure) ============

export type ShippingTier = { minSubtotalVnd: number; feeVnd: number };

export type ShippingSettings = {
  tiers: ShippingTier[];
  provinceSurcharge: Record<string, number>;
};

export const DEFAULT_SHIPPING_SETTINGS: ShippingSettings = {
  tiers: [
    { minSubtotalVnd: 0, feeVnd: 30000 },
    { minSubtotalVnd: 500000, feeVnd: 0 }
  ],
  provinceSurcharge: {}
};

/** Fee for a net subtotal: highest matching tier + province surcharge. */
export function shippingFee(settings: ShippingSettings, netSubtotalVnd: number, province: string): number {
  const applicable = settings.tiers
    .filter((tier) => netSubtotalVnd >= tier.minSubtotalVnd)
    .sort((a, b) => b.minSubtotalVnd - a.minSubtotalVnd)[0];
  const base = applicable?.feeVnd ?? 0;
  const surcharge = settings.provinceSurcharge[province] ?? 0;
  return base + surcharge;
}

// ============ Coupon builder + preview text (pure) ============

export const couponBuilderSchema = z
  .object({
    code: z.string().trim().min(3).max(40),
    type: z.enum(["percentage", "fixed_amount", "free_shipping"]),
    value: z.number().int().min(0),
    minSubtotalVnd: z.number().int().min(0).default(0),
    maxDiscountVnd: z.number().int().positive().nullable().optional(),
    appliesTo: z
      .object({
        collectionIds: z.array(z.string()).optional(),
        productIds: z.array(z.string()).optional()
      })
      .nullable()
      .optional(),
    usageLimitTotal: z.number().int().positive().nullable().optional(),
    usageLimitPerUser: z.number().int().positive().nullable().optional(),
    startsAt: z.string(),
    endsAt: z.string().nullable().optional(),
    isActive: z.boolean().default(true)
  })
  .refine((v) => v.type !== "percentage" || (v.value > 0 && v.value <= 100), {
    message: "Percentage value must be 1-100",
    path: ["value"]
  });
export type CouponBuilderInput = z.infer<typeof couponBuilderSchema>;

export type CouponDescriptor = {
  type: CouponType;
  value: number;
  minSubtotalVnd: number;
  maxDiscountVnd: number | null;
  appliesToLabel?: string | null;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  endsAt: string | null;
};

function vnd(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(n) + "đ";
}

/** Human-readable coupon summary, reused by the builder preview and emails. */
export function describeCoupon(c: CouponDescriptor): string {
  const parts: string[] = [];
  if (c.type === "percentage") {
    parts.push(`Giảm ${c.value}%${c.maxDiscountVnd ? ` (tối đa ${vnd(c.maxDiscountVnd)})` : ""}`);
  } else if (c.type === "fixed_amount") {
    parts.push(`Giảm ${vnd(c.value)}`);
  } else {
    parts.push("Miễn phí vận chuyển");
  }
  if (c.minSubtotalVnd > 0) parts.push(`cho đơn từ ${vnd(c.minSubtotalVnd)}`);
  if (c.appliesToLabel) parts.push(`chỉ áp dụng ${c.appliesToLabel}`);

  const limits: string[] = [];
  if (c.usageLimitPerUser) limits.push(`mỗi khách ${c.usageLimitPerUser} lần`);
  if (c.usageLimitTotal) limits.push(`tổng ${c.usageLimitTotal} lần`);
  let text = parts.join(", ") + ".";
  if (limits.length) text += ` ${capitalize(limits.join(", "))}.`;
  if (c.endsAt) text += ` Đến ${new Date(c.endsAt).toLocaleDateString("vi-VN")}.`;
  return text;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ============ Admin DTOs / schemas ============

export const adminOrderFiltersSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.string().optional(),
  sort: z.string().default("-created_at"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});
export type AdminOrderFilters = z.infer<typeof adminOrderFiltersSchema>;

export type AdminOrderRow = {
  id: string;
  number: string;
  email: string;
  phone: string;
  status: OrderStatus;
  totalVnd: number;
  refundedVnd: number;
  fulfillmentStatus: "unfulfilled" | "shipped" | "delivered";
  createdAt: string;
};

export type Paginated<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export const createFulfillmentSchema = z.object({
  carrier: z.enum(["ghn", "vtp", "self_delivery"]),
  trackingCode: z.string().trim().max(120).optional(),
  items: z
    .array(z.object({ orderItemId: z.string(), quantity: z.number().int().min(1) }))
    .min(1)
});
export type CreateFulfillmentInput = z.infer<typeof createFulfillmentSchema>;

export const refundSchema = z.object({
  items: z.array(z.object({ orderItemId: z.string(), quantity: z.number().int().min(0) })).min(1),
  refundShipping: z.boolean().default(false),
  reason: z.string().trim().min(1).max(500),
  restock: z.boolean().default(true)
});
export type RefundInput = z.infer<typeof refundSchema>;

export const orderNoteSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  isInternal: z.boolean().default(true)
});
export type OrderNoteInput = z.infer<typeof orderNoteSchema>;

export const createBatchSchema = z.object({
  productId: z.string().min(1),
  code: z.string().trim().min(1).max(60),
  roastDate: z.string(),
  bestBefore: z.string(),
  note: z.string().trim().max(500).optional(),
  status: z.enum(["planned", "roasted", "depleted"]).default("planned"),
  allocations: z.array(z.object({ variantId: z.string(), quantity: z.number().int().min(0) })).min(1)
});
export type CreateBatchInput = z.infer<typeof createBatchSchema>;

export const updateAllocationSchema = z.object({
  quantity: z.number().int().min(0)
});
export type UpdateAllocationInput = z.infer<typeof updateAllocationSchema>;

const variantDraftSchema = z.object({
  sku: z.string().trim().min(1).max(60),
  priceVnd: z.number().int().min(0),
  weightGram: z.number().int().min(1),
  optionValues: z.array(z.string()).min(1)
});

export const createProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: z.string().trim().max(200).optional(),
  description: z.string().max(5000).default(""),
  origin: z.string().max(120).optional(),
  process: z.string().max(60).optional(),
  roastLevel: z.string().max(40).optional(),
  variety: z.string().max(120).optional(),
  altitudeM: z.number().int().positive().optional(),
  tastingNotes: z.array(z.string()).default([]),
  seoTitle: z.string().max(160).optional(),
  seoDescription: z.string().max(320).optional(),
  status: z.enum(["draft", "active", "archived"]).default("draft"),
  options: z
    .array(z.object({ name: z.string().min(1), values: z.array(z.string().min(1)).min(1) }))
    .default([]),
  variants: z.array(variantDraftSchema).default([])
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema.partial().omit({ options: true, variants: true });
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const updateVariantSchema = z.object({
  priceVnd: z.number().int().min(0).optional(),
  isActive: z.boolean().optional()
});
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;

export type InventoryRow = {
  productName: string;
  variantLabel: string;
  variantId: string;
  batchId: string;
  batchCode: string;
  roastDate: string;
  allocated: number;
  reserved: number;
  sold: number;
  available: number;
  status: "in_stock" | "low" | "sold_out" | "preorder";
};

export type DashboardStats = {
  revenue30dVnd: number;
  orders30d: number;
  aovVnd: number;
  pendingOrders: number;
  lowStockVariants: number;
  cancelRate: number;
  revenueByDay: Array<{ day: string; revenueVnd: number }>;
  topProducts: Array<{ productName: string; unitsSold: number; revenueVnd: number }>;
  mrrVnd: number;
  activeSubscriptions: number;
  subscriptionChurnRate: number;
};
