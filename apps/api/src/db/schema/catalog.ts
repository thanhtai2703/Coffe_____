import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";

export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("draft"),
    origin: text("origin"),
    process: text("process"),
    roastLevel: text("roast_level"),
    variety: text("variety"),
    altitudeM: integer("altitude_m"),
    tastingNotes: text("tasting_notes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true })
  },
  (table) => ({
    activeStatusIdx: index("products_active_status_idx").on(table.status),
    tastingNotesIdx: index("products_tasting_notes_idx").using("gin", table.tastingNotes)
  })
);

export const productOptions = pgTable(
  "product_options",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull()
  },
  (table) => ({
    productOptionNameUnique: uniqueIndex("product_options_product_name_unique").on(
      table.productId,
      table.name
    )
  })
);

export const productOptionValues = pgTable(
  "product_option_values",
  {
    id: text("id").primaryKey(),
    optionId: text("option_id")
      .notNull()
      .references(() => productOptions.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    position: integer("position").notNull()
  },
  (table) => ({
    optionValueUnique: uniqueIndex("product_option_values_option_value_unique").on(
      table.optionId,
      table.value
    )
  })
);

export const variants = pgTable(
  "variants",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull().unique(),
    priceVnd: bigint("price_vnd", { mode: "number" }).notNull(),
    compareAtVnd: bigint("compare_at_vnd", { mode: "number" }),
    weightGram: integer("weight_gram").notNull(),
    position: integer("position").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    activeProductIdx: index("variants_active_product_idx").on(table.productId),
    priceAscIdx: index("variants_price_id_idx").on(table.priceVnd, table.id),
    priceDescIdx: index("variants_price_desc_id_idx").on(table.priceVnd, table.id)
  })
);

export const variantOptionValues = pgTable(
  "variant_option_values",
  {
    variantId: text("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    optionValueId: text("option_value_id")
      .notNull()
      .references(() => productOptionValues.id, { onDelete: "cascade" })
  },
  (table) => ({
    pk: primaryKey({ columns: [table.variantId, table.optionValueId] })
  })
);

export const batches = pgTable(
  "batches",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull().unique(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    roastDate: date("roast_date").notNull(),
    bestBefore: date("best_before").notNull(),
    status: text("status").notNull().default("planned"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    productRoastDateIdx: index("batches_product_roast_date_idx").on(table.productId, table.roastDate)
  })
);

export const batchAllocations = pgTable(
  "batch_allocations",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull()
  },
  (table) => ({
    batchVariantUnique: uniqueIndex("batch_allocations_batch_variant_unique").on(
      table.batchId,
      table.variantId
    ),
    variantIdx: index("batch_allocations_variant_idx").on(table.variantId)
  })
);

export const productImages = pgTable("product_images", {
  id: text("id").primaryKey(),
  productId: text("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  variantId: text("variant_id").references(() => variants.id, { onDelete: "set null" }),
  url: text("url").notNull(),
  alt: text("alt").notNull().default(""),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  blurHash: text("blur_hash"),
  position: integer("position").notNull()
});

export const collections = pgTable("collections", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  rule: jsonb("rule"),
  position: integer("position").notNull().default(0)
});

export const collectionProducts = pgTable(
  "collection_products",
  {
    collectionId: text("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    position: integer("position").notNull()
  },
  (table) => ({
    pk: primaryKey({ columns: [table.collectionId, table.productId] })
  })
);

export const productsRelations = relations(products, ({ many }) => ({
  options: many(productOptions),
  variants: many(variants),
  batches: many(batches),
  images: many(productImages)
}));
