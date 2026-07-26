import {
  bigint,
  bigserial,
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import { orders } from "./order.js";
import { users } from "./users.js";

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id),
    provider: text("provider").notNull(),
    providerRef: text("provider_ref"),
    amountVnd: bigint("amount_vnd", { mode: "number" }).notNull(),
    status: text("status").notNull(),
    method: text("method"),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    orderIdx: index("payments_order_idx").on(table.orderId),
    providerRefUnique: uniqueIndex("payments_provider_ref_unique").on(
      table.provider,
      table.providerRef
    )
  })
);

export const paymentEvents = pgTable(
  "payment_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    signatureOk: boolean("signature_ok").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    processError: text("process_error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    providerEventUnique: uniqueIndex("payment_events_provider_event_unique").on(
      table.provider,
      table.providerEventId
    )
  })
);

export const refunds = pgTable(
  "refunds",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id),
    paymentId: text("payment_id")
      .notNull()
      .references(() => payments.id),
    providerRef: text("provider_ref"),
    amountVnd: bigint("amount_vnd", { mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull(),
    createdBy: text("created_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    orderIdx: index("refunds_order_idx").on(table.orderId)
  })
);
