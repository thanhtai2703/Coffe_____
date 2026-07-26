import { z } from "zod";

export const OrderStatus = z.enum([
  "pending",
  "awaiting_payment",
  "payment_failed",
  "paid",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "expired",
  "refunded",
  "partially_refunded",
  "needs_attention"
]);
export type OrderStatus = z.infer<typeof OrderStatus>;

export const shippingAddressSchema = z.object({
  recipient: z.string().min(1).max(120),
  phone: z.string().min(6).max(20),
  line1: z.string().min(1).max(200),
  ward: z.string().min(1).max(120),
  district: z.string().min(1).max(120),
  province: z.string().min(1).max(120),
  note: z.string().max(500).optional()
});
export type ShippingAddressInput = z.infer<typeof shippingAddressSchema>;

export const createOrderSchema = z.object({
  email: z.string().email(),
  phone: z.string().min(6).max(20),
  shipping: shippingAddressSchema,
  couponCode: z.string().max(60).optional(),
  /** Client confirms it accepts a price that changed since the cart snapshot. */
  confirmPrice: z.boolean().optional()
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderLookupSchema = z.object({
  email: z.string().email(),
  number: z.string().min(1).max(40)
});
export type OrderLookupInput = z.infer<typeof orderLookupSchema>;

export type OrderItemResponse = {
  id: string;
  variantId: string | null;
  sku: string;
  productName: string;
  variantLabel: string;
  imageUrl: string | null;
  unitPriceVnd: number;
  quantity: number;
  lineSubtotalVnd: number;
  lineDiscountVnd: number;
  lineTotalVnd: number;
  roastDate: string | null;
  refundedQty: number;
};

export type OrderEventResponse = {
  id: number;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorType: string;
  createdAt: string;
};

export type OrderResponse = {
  id: string;
  number: string;
  status: OrderStatus;
  email: string;
  phone: string;
  shipping: {
    recipient: string;
    phone: string;
    line1: string;
    ward: string;
    district: string;
    province: string;
    note: string | null;
  };
  items: OrderItemResponse[];
  subtotalVnd: number;
  discountVnd: number;
  shippingVnd: number;
  totalVnd: number;
  refundedVnd: number;
  couponCode: string | null;
  reserveExpiresAt: string | null;
  placedAt: string | null;
  createdAt: string;
  events?: OrderEventResponse[];
};

export type PriceChange = {
  variantId: string;
  productName: string;
  from: number;
  to: number;
};

export type CreateOrderResponse = {
  order: OrderResponse;
  payment: {
    id: string;
    clientSecret: string;
    amountVnd: number;
    provider: string;
  };
};
