import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { variants } from "./catalog.js";
import { users } from "./users.js";

export const addresses = pgTable(
  "addresses",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recipient: text("recipient").notNull(),
    phone: text("phone").notNull(),
    line1: text("line1").notNull(),
    ward: text("ward").notNull(),
    district: text("district").notNull(),
    province: text("province").notNull(),
    note: text("note"),
    isDefault: boolean("is_default").notNull().default(false),
    deletedAt: timestamp("deleted_at", { withTimezone: true })
  },
  (table) => ({
    defaultIdx: uniqueIndex("addresses_one_default_per_user_idx").on(table.userId)
  })
);

export const carts = pgTable(
  "carts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestToken: text("guest_token").unique(),
    status: text("status").notNull().default("active"),
    mergedInto: text("merged_into"),
    currency: text("currency").notNull().default("VND"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull()
  },
  (table) => ({
    activeUserIdx: uniqueIndex("carts_one_active_per_user_idx").on(table.userId),
    guestTokenIdx: index("carts_guest_token_idx").on(table.guestToken)
  })
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull(),
    unitPriceVnd: integer("unit_price_vnd").notNull(),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull(),
    imageUrl: text("image_url"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    cartIdx: index("cart_items_cart_id_idx").on(table.cartId),
    cartVariantUnique: uniqueIndex("cart_items_cart_variant_unique").on(table.cartId, table.variantId)
  })
);
