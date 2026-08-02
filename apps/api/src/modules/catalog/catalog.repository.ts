import { Injectable } from "@nestjs/common";
import {
  Collection,
  decodeCursor,
  encodeCursor,
  ProductFacets,
  ProductFilters,
  ProductListResponse,
  stockStatus,
  type ProductImage,
  type VariantAvailability
} from "@rangxay/contracts";
import { sqlClient as sql } from "../../db/client.js";

type ProductCardRow = {
  id: string;
  slug: string;
  name: string;
  origin: string | null;
  process: string | null;
  roast_level: string | null;
  tasting_notes: string[];
  price_from_vnd: number;
  available_total: number;
  created_at: Date;
  image: ProductImage | null;
  active_batch: VariantAvailability["batch"] | null;
};

type ProductRow = ProductCardRow & {
  description: string;
  variety: string | null;
  altitude_m: number | null;
  seo_title: string | null;
  seo_description: string | null;
};

type ProductOptionRow = {
  option_id: string;
  option_name: string;
  option_position: number;
  value_id: string;
  value: string;
  value_position: number;
};

type VariantRow = {
  id: string;
  sku: string;
  price_vnd: number;
  compare_at_vnd: number | null;
  weight_gram: number;
  position: number;
  is_active: boolean;
  option_id: string;
  option_name: string;
  value_id: string;
  value: string;
};

type AvailabilityRow = {
  variant_id: string;
  available: number;
  batch_id: string | null;
  code: string | null;
  roast_date: string | null;
  best_before: string | null;
};

@Injectable()
export class CatalogRepository {
  async listProducts(filters: ProductFilters): Promise<ProductListResponse> {
    const params: unknown[] = [];
    const where = this.productWhere(filters, params);
    const aggregateWhere: string[] = [];
    const cursor = filters.cursor ? decodeCursor(filters.cursor) : undefined;

    if (filters.priceMin !== undefined) {
      params.push(filters.priceMin);
      aggregateWhere.push(`price_from_vnd >= $${params.length}`);
    }
    if (filters.priceMax !== undefined) {
      params.push(filters.priceMax);
      aggregateWhere.push(`price_from_vnd <= $${params.length}`);
    }
    if (filters.inStock === true) {
      aggregateWhere.push(`available_total > 0`);
    }
    if (cursor) {
      params.push(cursor.v, cursor.id);
      const valueParam = `$${params.length - 1}`;
      const idParam = `$${params.length}`;
      if (filters.sort === "price_asc") {
        aggregateWhere.push(`(price_from_vnd > ${valueParam} OR (price_from_vnd = ${valueParam} AND id > ${idParam}))`);
      } else if (filters.sort === "price_desc") {
        aggregateWhere.push(`(price_from_vnd < ${valueParam} OR (price_from_vnd = ${valueParam} AND id > ${idParam}))`);
      } else {
        aggregateWhere.push(`(created_at < ${valueParam}::timestamptz OR (created_at = ${valueParam}::timestamptz AND id < ${idParam}))`);
      }
    }

    const orderBy =
      filters.sort === "price_asc"
        ? "price_from_vnd ASC, id ASC"
        : filters.sort === "price_desc"
          ? "price_from_vnd DESC, id ASC"
          : "created_at DESC, id DESC";

    params.push(filters.pageSize + 1);
    const rows = await sql.unsafe<ProductCardRow[]>(
      `
      WITH cards AS (
        SELECT
          p.id,
          p.slug,
          p.name,
          p.origin,
          p.process,
          p.roast_level,
          p.tasting_notes,
          COALESCE(MIN(v.price_vnd), 0)::int AS price_from_vnd,
          COALESCE(SUM(va.available), 0)::int AS available_total,
          p.created_at,
          (
            SELECT jsonb_build_object(
              'id', pi.id,
              'url', pi.url,
              'alt', pi.alt,
              'width', pi.width,
              'height', pi.height,
              'position', pi.position,
              'variantId', pi.variant_id
            )
            FROM product_images pi
            WHERE pi.product_id = p.id
            ORDER BY pi.position ASC
            LIMIT 1
          ) AS image,
          (
            SELECT jsonb_build_object(
              'id', b.id,
              'code', b.code,
              'roastDate', b.roast_date,
              'bestBefore', b.best_before
            )
            FROM batches b
            JOIN batch_allocations ba ON ba.batch_id = b.id
            JOIN variants bv ON bv.id = ba.variant_id
            WHERE b.product_id = p.id AND bv.is_active
            ORDER BY
              CASE
                WHEN ba.quantity > 0 AND b.roast_date <= CURRENT_DATE THEN 0
                WHEN ba.quantity > 0 AND b.roast_date > CURRENT_DATE THEN 1
                ELSE 2
              END,
              b.roast_date DESC
            LIMIT 1
          ) AS active_batch
        FROM products p
        JOIN variants v ON v.product_id = p.id AND v.is_active
        LEFT JOIN variant_availability va ON va.variant_id = v.id
        WHERE ${where.join(" AND ")}
        GROUP BY p.id
      )
      SELECT *
      FROM cards
      ${aggregateWhere.length > 0 ? `WHERE ${aggregateWhere.join(" AND ")}` : ""}
      ORDER BY ${orderBy}
      LIMIT $${params.length}
      `,
      params as never[]
    );

    const hasNextPage = rows.length > filters.pageSize;
    const pageRows = hasNextPage ? rows.slice(0, filters.pageSize) : rows;
    const last = pageRows.at(-1);
    const nextCursor =
      hasNextPage && last
        ? encodeCursor({
            v: filters.sort === "newest" ? last.created_at.toISOString() : last.price_from_vnd,
            id: last.id
          })
        : undefined;

    return {
      items: pageRows.map((row) => this.mapCard(row)),
      pageInfo: { hasNextPage, nextCursor },
      facets: await this.getFacets(filters)
    };
  }

  async getProductBySlug(slug: string): Promise<ProductRow | undefined> {
    const rows = await sql.unsafe<ProductRow[]>(
      `
      WITH card AS (
        SELECT
          p.id,
          p.slug,
          p.name,
          p.description,
          p.origin,
          p.process,
          p.roast_level,
          p.variety,
          p.altitude_m,
          p.tasting_notes,
          p.seo_title,
          p.seo_description,
          COALESCE(MIN(v.price_vnd), 0)::int AS price_from_vnd,
          COALESCE(SUM(va.available), 0)::int AS available_total,
          p.created_at,
          (
            SELECT jsonb_build_object(
              'id', pi.id,
              'url', pi.url,
              'alt', pi.alt,
              'width', pi.width,
              'height', pi.height,
              'position', pi.position,
              'variantId', pi.variant_id
            )
            FROM product_images pi
            WHERE pi.product_id = p.id
            ORDER BY pi.position ASC
            LIMIT 1
          ) AS image,
          (
            SELECT jsonb_build_object(
              'id', b.id,
              'code', b.code,
              'roastDate', b.roast_date,
              'bestBefore', b.best_before
            )
            FROM batches b
            JOIN batch_allocations ba ON ba.batch_id = b.id
            JOIN variants bv ON bv.id = ba.variant_id
            WHERE b.product_id = p.id AND bv.is_active
            ORDER BY
              CASE
                WHEN ba.quantity > 0 AND b.roast_date <= CURRENT_DATE THEN 0
                WHEN ba.quantity > 0 AND b.roast_date > CURRENT_DATE THEN 1
                ELSE 2
              END,
              b.roast_date DESC
            LIMIT 1
          ) AS active_batch
        FROM products p
        JOIN variants v ON v.product_id = p.id AND v.is_active
        LEFT JOIN variant_availability va ON va.variant_id = v.id
        WHERE p.slug = $1 AND p.status = 'active'
        GROUP BY p.id
      )
      SELECT * FROM card
      `,
      [slug]
    );
    return rows[0];
  }

  async getOptions(productId: string) {
    const rows = await sql.unsafe<ProductOptionRow[]>(
      `
      SELECT
        po.id AS option_id,
        po.name AS option_name,
        po.position AS option_position,
        pov.id AS value_id,
        pov.value,
        pov.position AS value_position
      FROM product_options po
      JOIN product_option_values pov ON pov.option_id = po.id
      WHERE po.product_id = $1
      ORDER BY po.position ASC, pov.position ASC
      `,
      [productId]
    );
    return rows;
  }

  async getVariants(productId: string) {
    return sql.unsafe<VariantRow[]>(
      `
      SELECT
        v.id,
        v.sku,
        v.price_vnd::int,
        v.compare_at_vnd::int,
        v.weight_gram,
        v.position,
        v.is_active,
        po.id AS option_id,
        po.name AS option_name,
        pov.id AS value_id,
        pov.value
      FROM variants v
      JOIN variant_option_values vov ON vov.variant_id = v.id
      JOIN product_option_values pov ON pov.id = vov.option_value_id
      JOIN product_options po ON po.id = pov.option_id
      WHERE v.product_id = $1
      ORDER BY v.position ASC, po.position ASC
      `,
      [productId]
    );
  }

  async getImages(productId: string) {
    return sql.unsafe<ProductImage[]>(
      `
      SELECT
        id,
        url,
        alt,
        width,
        height,
        position,
        variant_id AS "variantId"
      FROM product_images
      WHERE product_id = $1
      ORDER BY position ASC
      `,
      [productId]
    );
  }

  async getAvailability(variantId: string) {
    const rows = await sql.unsafe<AvailabilityRow[]>(
      `
      SELECT
        va.variant_id,
        va.available::int,
        b.id AS batch_id,
        b.code,
        b.roast_date,
        b.best_before
      FROM variant_availability va
      JOIN batches b ON b.id = va.batch_id
      WHERE va.variant_id = $1
      ORDER BY
        CASE
          WHEN va.available > 0 AND b.roast_date <= CURRENT_DATE THEN 0
          WHEN va.available > 0 AND b.roast_date > CURRENT_DATE THEN 1
          ELSE 2
        END,
        b.roast_date DESC
      LIMIT 1
      `,
      [variantId]
    );
    return rows[0];
  }

  async search(query: string, limit = 8) {
    // Full-text (search_vector) with a trigram/unaccent fallback so "cau dat"
    // matches "Cầu Đất" and typos still surface results.
    const rows = await sql.unsafe<
      Array<{ id: string; slug: string; name: string; origin: string | null; price_from_vnd: number; image_url: string | null }>
    >(
      `
      SELECT
        p.id, p.slug, p.name, p.origin,
        COALESCE(MIN(v.price_vnd), 0)::int AS price_from_vnd,
        (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.position ASC LIMIT 1) AS image_url
      FROM products p
      JOIN variants v ON v.product_id = p.id AND v.is_active
      WHERE p.status = 'active'
        AND (
          p.search_vector @@ plainto_tsquery('simple', rx_immutable_unaccent($1))
          OR rx_immutable_unaccent(p.name) ILIKE '%' || rx_immutable_unaccent($1) || '%'
          OR similarity(p.name, $1) > 0.2
        )
      GROUP BY p.id
      ORDER BY ts_rank(p.search_vector, plainto_tsquery('simple', rx_immutable_unaccent($1))) DESC,
               similarity(p.name, $1) DESC
      LIMIT $2
      `,
      [query, limit]
    );
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      origin: row.origin,
      priceFromVnd: row.price_from_vnd,
      imageUrl: row.image_url
    }));
  }

  async listCollections(): Promise<Collection[]> {
    return sql.unsafe<Collection[]>(
      `
      SELECT id, slug, name, description, position
      FROM collections
      ORDER BY position ASC, name ASC
      `
    );
  }

  async getCollectionRow(slug: string): Promise<Collection | undefined> {
    const rows = await sql.unsafe<Collection[]>(
      `
      SELECT id, slug, name, description, position
      FROM collections
      WHERE slug = $1
      LIMIT 1
      `,
      [slug]
    );
    return rows[0];
  }

  async getFacets(filters: Pick<ProductFilters, "collection">): Promise<ProductFacets> {
    const params: unknown[] = [];
    const facetFilters: ProductFilters = {
      roastLevel: [],
      process: [],
      sort: "newest",
      pageSize: 24,
      ...(filters.collection ? { collection: filters.collection } : {})
    };
    const where = this.productWhere(facetFilters, params);
    const rows = await sql.unsafe<
      Array<{
        roast_level_counts: Array<{ value: string; count: number }>;
        process_counts: Array<{ value: string; count: number }>;
        tasting_note_counts: Array<{ value: string; count: number }>;
        min_price: number;
        max_price: number;
      }>
    >(
      `
      WITH scoped AS (
        SELECT p.*, MIN(v.price_vnd)::int AS price_from_vnd
        FROM products p
        JOIN variants v ON v.product_id = p.id AND v.is_active
        WHERE ${where.join(" AND ")}
        GROUP BY p.id
      )
      SELECT
        COALESCE((SELECT jsonb_agg(jsonb_build_object('value', roast_level, 'count', count))
          FROM (SELECT roast_level, COUNT(*)::int AS count FROM scoped WHERE roast_level IS NOT NULL GROUP BY roast_level ORDER BY roast_level) r), '[]'::jsonb) AS roast_level_counts,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('value', process, 'count', count))
          FROM (SELECT process, COUNT(*)::int AS count FROM scoped WHERE process IS NOT NULL GROUP BY process ORDER BY process) p), '[]'::jsonb) AS process_counts,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('value', note, 'count', count))
          FROM (SELECT note, COUNT(*)::int AS count FROM scoped, unnest(tasting_notes) AS note GROUP BY note ORDER BY count DESC, note LIMIT 12) n), '[]'::jsonb) AS tasting_note_counts,
        COALESCE(MIN(price_from_vnd), 0)::int AS min_price,
        COALESCE(MAX(price_from_vnd), 0)::int AS max_price
      FROM scoped
      `,
      params as never[]
    );

    const row = rows[0];
    return {
      roastLevel: (row?.roast_level_counts ?? []) as ProductFacets["roastLevel"],
      process: (row?.process_counts ?? []) as ProductFacets["process"],
      tastingNotes: row?.tasting_note_counts ?? [],
      price: { min: row?.min_price ?? 0, max: row?.max_price ?? 0 }
    };
  }

  mapCard(row: ProductCardRow) {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      origin: row.origin,
      process: row.process as never,
      roastLevel: row.roast_level as never,
      tastingNotes: row.tasting_notes,
      priceFromVnd: row.price_from_vnd,
      image: row.image ?? undefined,
      activeBatch: row.active_batch ?? undefined,
      stockStatus: stockStatus(
        row.available_total,
        row.active_batch ? new Date(row.active_batch.roastDate) : new Date("1970-01-01")
      )
    };
  }

  private productWhere(filters: ProductFilters, params: unknown[]) {
    const where = ["p.status = 'active'"];
    if (filters.collection && filters.collection !== "all") {
      params.push(filters.collection);
      where.push(`(
        EXISTS (
          SELECT 1
          FROM collection_products cp
          JOIN collections c ON c.id = cp.collection_id
          WHERE cp.product_id = p.id AND c.slug = $${params.length}
        )
        OR EXISTS (
          SELECT 1
          FROM collections c
          WHERE c.slug = $${params.length}
            AND c.rule IS NOT NULL
            AND (c.rule->>'roast_level') = p.roast_level
        )
      )`);
    }
    if (filters.roastLevel.length > 0) {
      params.push(filters.roastLevel);
      where.push(`p.roast_level = ANY($${params.length}::text[])`);
    }
    if (filters.process.length > 0) {
      params.push(filters.process);
      where.push(`p.process = ANY($${params.length}::text[])`);
    }
    return where;
  }
}
