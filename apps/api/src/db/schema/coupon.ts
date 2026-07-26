import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import { orders } from "./order.js";
import { users } from "./users.js";

export const coupons = pgTable("coupons", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  codeNormalized: text("code_normalized").notNull().unique(),
  type: text("type").notNull(),
  value: bigint("value", { mode: "number" }).notNull(),
  minSubtotalVnd: bigint("min_subtotal_vnd", { mode: "number" }).notNull().default(0),
  maxDiscountVnd: bigint("max_discount_vnd", { mode: "number" }),
  appliesTo: jsonb("applies_to"),
  usageLimitTotal: integer("usage_limit_total"),
  usageLimitPerUser: integer("usage_limit_per_user").default(1),
  usedCount: integer("used_count").notNull().default(0),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true)
});

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: text("id").primaryKey(),
    couponId: text("coupon_id")
      .notNull()
      .references(() => coupons.id),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id),
    userId: text("user_id").references(() => users.id),
    email: text("email").notNull(),
    amountVnd: bigint("amount_vnd", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    couponOrderUnique: uniqueIndex("coupon_redemptions_coupon_order_unique").on(
      table.couponId,
      table.orderId
    ),
    emailIdx: index("coupon_redemptions_email_idx").on(table.couponId, table.email),
    userIdx: index("coupon_redemptions_user_idx").on(table.couponId, table.userId)
  })
);
