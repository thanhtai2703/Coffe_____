import {
  bigserial,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import { variants } from "./catalog.js";
import { orders } from "./order.js";
import { users } from "./users.js";

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    status: text("status").notNull(),
    intervalUnit: text("interval_unit").notNull(),
    intervalCount: integer("interval_count").notNull().default(1),
    anchorDay: integer("anchor_day"),
    nextBillingAt: timestamp("next_billing_at", { withTimezone: true }).notNull(),
    currentCycle: integer("current_cycle").notNull().default(0),
    shipRecipient: text("ship_recipient").notNull(),
    shipPhone: text("ship_phone").notNull(),
    shipLine1: text("ship_line1").notNull(),
    shipWard: text("ship_ward").notNull(),
    shipDistrict: text("ship_district").notNull(),
    shipProvince: text("ship_province").notNull(),
    email: text("email").notNull().default(""),
    paymentMethodRef: text("payment_method_ref"),
    discountPercent: integer("discount_percent").notNull().default(5),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    pausedUntil: timestamp("paused_until", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    dueIdx: index("subscriptions_due_idx").on(table.nextBillingAt),
    userIdx: index("subscriptions_user_idx").on(table.userId)
  })
);

export const subscriptionItems = pgTable(
  "subscription_items",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull()
  },
  (table) => ({
    subVariantUnique: uniqueIndex("subscription_items_sub_variant_unique").on(
      table.subscriptionId,
      table.variantId
    )
  })
);

export const subscriptionCycles = pgTable(
  "subscription_cycles",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    cycleNumber: integer("cycle_number").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: text("status").notNull(),
    orderId: text("order_id").references(() => orders.id),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    subCycleUnique: uniqueIndex("subscription_cycles_sub_cycle_unique").on(
      table.subscriptionId,
      table.cycleNumber
    )
  })
);

export const subscriptionEvents = pgTable(
  "subscription_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actorType: text("actor_type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    subIdx: index("subscription_events_sub_idx").on(table.subscriptionId, table.id)
  })
);
