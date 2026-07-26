import {
  bigint,
  bigserial,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp
} from "drizzle-orm/pg-core";
import { batches, variants } from "./catalog.js";
import { carts } from "./cart.js";
import { users } from "./users.js";

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    number: text("number").notNull().unique(),
    userId: text("user_id").references(() => users.id),
    cartId: text("cart_id").references(() => carts.id),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    status: text("status").notNull().default("pending"),
    lookupToken: text("lookup_token").notNull(),
    shipRecipient: text("ship_recipient").notNull(),
    shipPhone: text("ship_phone").notNull(),
    shipLine1: text("ship_line1").notNull(),
    shipWard: text("ship_ward").notNull(),
    shipDistrict: text("ship_district").notNull(),
    shipProvince: text("ship_province").notNull(),
    shipNote: text("ship_note"),
    subtotalVnd: bigint("subtotal_vnd", { mode: "number" }).notNull(),
    discountVnd: bigint("discount_vnd", { mode: "number" }).notNull().default(0),
    shippingVnd: bigint("shipping_vnd", { mode: "number" }).notNull().default(0),
    totalVnd: bigint("total_vnd", { mode: "number" }).notNull(),
    refundedVnd: bigint("refunded_vnd", { mode: "number" }).notNull().default(0),
    couponCode: text("coupon_code"),
    reserveExpiresAt: timestamp("reserve_expires_at", { withTimezone: true }),
    placedAt: timestamp("placed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    userCreatedIdx: index("orders_user_created_idx").on(table.userId, table.createdAt),
    activeStatusIdx: index("orders_active_status_idx").on(table.status)
  })
);

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    variantId: text("variant_id").references(() => variants.id, { onDelete: "set null" }),
    sku: text("sku").notNull(),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull(),
    imageUrl: text("image_url"),
    unitPriceVnd: bigint("unit_price_vnd", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
    lineSubtotalVnd: bigint("line_subtotal_vnd", { mode: "number" }).notNull(),
    lineDiscountVnd: bigint("line_discount_vnd", { mode: "number" }).notNull().default(0),
    lineTotalVnd: bigint("line_total_vnd", { mode: "number" }).notNull(),
    batchId: text("batch_id").references(() => batches.id),
    roastDate: date("roast_date"),
    refundedQty: integer("refunded_qty").notNull().default(0)
  },
  (table) => ({
    orderIdx: index("order_items_order_idx").on(table.orderId)
  })
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    payload: jsonb("payload").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    orderIdx: index("order_events_order_idx").on(table.orderId, table.id)
  })
);
