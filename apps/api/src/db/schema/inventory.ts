import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { batches, variants } from "./catalog.js";
import { orders } from "./order.js";

export const inventoryReservations = pgTable(
  "inventory_reservations",
  {
    id: text("id").primaryKey(),
    variantId: text("variant_id")
      .notNull()
      .references(() => variants.id),
    batchId: text("batch_id")
      .notNull()
      .references(() => batches.id),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    status: text("status").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    committedAt: timestamp("committed_at", { withTimezone: true })
  },
  (table) => ({
    activeIdx: index("inventory_reservations_active_idx").on(
      table.variantId,
      table.batchId,
      table.status
    ),
    expiryIdx: index("inventory_reservations_expiry_idx").on(table.expiresAt),
    orderIdx: index("inventory_reservations_order_idx").on(table.orderId)
  })
);
