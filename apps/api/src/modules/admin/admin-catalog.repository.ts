import { Injectable } from "@nestjs/common";
import type { InventoryRow } from "@rangxay/contracts";
import type { TransactionSql } from "postgres";
import { sqlClient as sql } from "../../db/client.js";

@Injectable()
export class AdminCatalogRepository {
  async takenSlugs(): Promise<Set<string>> {
    const rows = await sql.unsafe<Array<{ slug: string }>>(`SELECT slug FROM products`);
    return new Set(rows.map((r) => r.slug));
  }

  async insertProduct(
    tx: TransactionSql,
    input: {
      id: string;
      slug: string;
      name: string;
      description: string;
      status: string;
      origin: string | null;
      process: string | null;
      roastLevel: string | null;
      variety: string | null;
      altitudeM: number | null;
      tastingNotes: string[];
      seoTitle: string | null;
      seoDescription: string | null;
    }
  ): Promise<void> {
    await tx.unsafe(
      `INSERT INTO products (id, slug, name, description, status, origin, process, roast_level, variety, altitude_m, tasting_notes, seo_title, seo_description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        input.id, input.slug, input.name, input.description, input.status, input.origin, input.process,
        input.roastLevel, input.variety, input.altitudeM, input.tastingNotes, input.seoTitle, input.seoDescription
      ]
    );
  }

  async insertOption(tx: TransactionSql, input: { id: string; productId: string; name: string; position: number }) {
    await tx.unsafe(`INSERT INTO product_options (id, product_id, name, position) VALUES ($1,$2,$3,$4)`, [
      input.id,
      input.productId,
      input.name,
      input.position
    ]);
  }

  async insertOptionValue(tx: TransactionSql, input: { id: string; optionId: string; value: string; position: number }) {
    await tx.unsafe(`INSERT INTO product_option_values (id, option_id, value, position) VALUES ($1,$2,$3,$4)`, [
      input.id,
      input.optionId,
      input.value,
      input.position
    ]);
  }

  async insertVariant(
    tx: TransactionSql,
    input: { id: string; productId: string; sku: string; priceVnd: number; weightGram: number; position: number; optionValueIds: string[] }
  ) {
    await tx.unsafe(
      `INSERT INTO variants (id, product_id, sku, price_vnd, weight_gram, position, is_active) VALUES ($1,$2,$3,$4,$5,$6,true)`,
      [input.id, input.productId, input.sku, input.priceVnd, input.weightGram, input.position]
    );
    for (const ovId of input.optionValueIds) {
      await tx.unsafe(`INSERT INTO variant_option_values (variant_id, option_value_id) VALUES ($1,$2)`, [
        input.id,
        ovId
      ]);
    }
  }

  async getProduct(id: string) {
    const rows = await sql.unsafe<
      Array<{
        id: string;
        slug: string;
        name: string;
        description: string;
        status: string;
        origin: string | null;
        process: string | null;
        roast_level: string | null;
        variety: string | null;
        altitude_m: number | null;
        tasting_notes: string[];
        seo_title: string | null;
        seo_description: string | null;
      }>
    >(`SELECT * FROM products WHERE id = $1 LIMIT 1`, [id]);
    return rows[0];
  }

  async listProductsAdmin() {
    return sql.unsafe<
      Array<{ id: string; slug: string; name: string; status: string; variant_count: number; created_at: Date }>
    >(
      `SELECT p.id, p.slug, p.name, p.status,
              (SELECT COUNT(*)::int FROM variants v WHERE v.product_id = p.id) AS variant_count,
              p.created_at
       FROM products p ORDER BY p.created_at DESC`
    );
  }

  async updateProduct(tx: TransactionSql, id: string, fields: Record<string, unknown>): Promise<void> {
    const keys = Object.keys(fields);
    if (keys.length === 0) return;
    const set = keys.map((key, i) => `${key} = $${i + 2}`).join(", ");
    await tx.unsafe(`UPDATE products SET ${set}, updated_at = now() WHERE id = $1`, [id, ...Object.values(fields)] as never[]);
  }

  async getVariant(id: string) {
    const rows = await sql.unsafe<Array<{ id: string; product_id: string; price_vnd: number; is_active: boolean }>>(
      `SELECT id, product_id, price_vnd::int AS price_vnd, is_active FROM variants WHERE id = $1 LIMIT 1`,
      [id]
    );
    return rows[0];
  }

  async variantHasOrders(variantId: string): Promise<boolean> {
    const rows = await sql.unsafe<Array<{ n: number }>>(
      `SELECT COUNT(*)::int AS n FROM order_items WHERE variant_id = $1`,
      [variantId]
    );
    return (rows[0]?.n ?? 0) > 0;
  }

  async updateVariant(tx: TransactionSql, id: string, fields: Record<string, unknown>): Promise<void> {
    const keys = Object.keys(fields);
    if (keys.length === 0) return;
    const set = keys.map((key, i) => `${key} = $${i + 2}`).join(", ");
    await tx.unsafe(`UPDATE variants SET ${set} WHERE id = $1`, [id, ...Object.values(fields)] as never[]);
  }

  async cartsContainingVariant(variantId: string): Promise<number> {
    const rows = await sql.unsafe<Array<{ n: number }>>(
      `SELECT COUNT(DISTINCT cart_id)::int AS n FROM cart_items WHERE variant_id = $1`,
      [variantId]
    );
    return rows[0]?.n ?? 0;
  }

  async productSlug(productId: string): Promise<string | undefined> {
    const rows = await sql.unsafe<Array<{ slug: string }>>(`SELECT slug FROM products WHERE id = $1`, [productId]);
    return rows[0]?.slug;
  }

  // ----- batches -----

  async insertBatch(
    tx: TransactionSql,
    input: { id: string; code: string; productId: string; roastDate: string; bestBefore: string; note: string | null; status: string }
  ): Promise<void> {
    await tx.unsafe(
      `INSERT INTO batches (id, code, product_id, roast_date, best_before, status, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [input.id, input.code, input.productId, input.roastDate, input.bestBefore, input.status, input.note]
    );
  }

  async insertAllocation(tx: TransactionSql, input: { id: string; batchId: string; variantId: string; quantity: number }) {
    await tx.unsafe(`INSERT INTO batch_allocations (id, batch_id, variant_id, quantity) VALUES ($1,$2,$3,$4)`, [
      input.id,
      input.batchId,
      input.variantId,
      input.quantity
    ]);
  }

  async listBatches() {
    return sql.unsafe<
      Array<{
        id: string;
        code: string;
        product_name: string;
        roast_date: string;
        best_before: string;
        status: string;
        allocated: number;
      }>
    >(
      `SELECT b.id, b.code, p.name AS product_name, b.roast_date::text, b.best_before::text, b.status,
              COALESCE((SELECT SUM(quantity) FROM batch_allocations ba WHERE ba.batch_id = b.id), 0)::int AS allocated
       FROM batches b JOIN products p ON p.id = b.product_id
       ORDER BY b.roast_date DESC`
    );
  }

  async getAllocation(id: string) {
    const rows = await sql.unsafe<Array<{ id: string; variant_id: string; batch_id: string; quantity: number }>>(
      `SELECT id, variant_id, batch_id, quantity FROM batch_allocations WHERE id = $1 LIMIT 1`,
      [id]
    );
    return rows[0];
  }

  /** Active reservations (held-unexpired + committed) already claimed against a variant/batch. */
  async claimedForAllocation(variantId: string, batchId: string): Promise<number> {
    const rows = await sql.unsafe<Array<{ total: number }>>(
      `SELECT COALESCE(SUM(quantity), 0)::int AS total FROM inventory_reservations
       WHERE variant_id = $1 AND batch_id = $2 AND (status = 'committed' OR (status = 'held' AND expires_at > now()))`,
      [variantId, batchId]
    );
    return rows[0]?.total ?? 0;
  }

  async setAllocationQuantity(id: string, quantity: number): Promise<void> {
    await sql.unsafe(`UPDATE batch_allocations SET quantity = $2 WHERE id = $1`, [id, quantity]);
  }

  async setBatchStatus(id: string, status: string): Promise<void> {
    await sql.unsafe(`UPDATE batches SET status = $2 WHERE id = $1`, [id, status]);
  }

  // ----- inventory -----

  async inventory(): Promise<InventoryRow[]> {
    const rows = await sql.unsafe<
      Array<{
        product_name: string;
        variant_label: string;
        variant_id: string;
        batch_id: string;
        batch_code: string;
        roast_date: string;
        allocated: number;
        reserved: number;
        sold: number;
        available: number;
      }>
    >(
      `
      SELECT
        p.name AS product_name,
        COALESCE((
          SELECT string_agg(pov.value, ' · ' ORDER BY po.position)
          FROM variant_option_values vov
          JOIN product_option_values pov ON pov.id = vov.option_value_id
          JOIN product_options po ON po.id = pov.option_id
          WHERE vov.variant_id = v.id
        ), v.sku) AS variant_label,
        va.variant_id, va.batch_id, b.code AS batch_code, b.roast_date::text,
        va.allocated::int, va.reserved::int, va.sold::int, va.available::int
      FROM variant_availability va
      JOIN batches b ON b.id = va.batch_id
      JOIN variants v ON v.id = va.variant_id
      JOIN products p ON p.id = v.product_id
      ORDER BY p.name, variant_label, b.roast_date DESC
      `
    );

    return rows.map((row) => ({
      productName: row.product_name,
      variantLabel: row.variant_label,
      variantId: row.variant_id,
      batchId: row.batch_id,
      batchCode: row.batch_code,
      roastDate: row.roast_date,
      allocated: row.allocated,
      reserved: row.reserved,
      sold: row.sold,
      available: row.available,
      status: inventoryStatus(row.available, row.roast_date)
    }));
  }
}

function inventoryStatus(available: number, roastDate: string): InventoryRow["status"] {
  const isFuture = new Date(roastDate).getTime() > Date.now();
  if (isFuture) return "preorder";
  if (available <= 0) return "sold_out";
  if (available <= 3) return "low";
  return "in_stock";
}
