import { Injectable } from "@nestjs/common";
import {
  ProductDetail,
  ProductFilters,
  stockStatus,
  type ProductOption,
  type VariantSummary
} from "@rangxay/contracts";
import { ErrorCode } from "@rangxay/contracts";
import { DomainError } from "../../lib/domain-error.js";
import { CatalogRepository } from "./catalog.repository.js";

@Injectable()
export class CatalogService {
  constructor(private readonly catalog: CatalogRepository) {}

  async listProducts(filters: ProductFilters) {
    return this.catalog.listProducts(filters);
  }

  async search(query: string) {
    const trimmed = query.trim();
    if (trimmed.length < 2) return { items: [] };
    return { items: await this.catalog.search(trimmed) };
  }

  async getProduct(slug: string): Promise<ProductDetail> {
    const product = await this.catalog.getProductBySlug(slug);
    if (!product) {
      throw new DomainError(ErrorCode.NOT_FOUND, "Product not found", { slug }, 404);
    }

    const [optionRows, variantRows, images, related] = await Promise.all([
      this.catalog.getOptions(product.id),
      this.catalog.getVariants(product.id),
      this.catalog.getImages(product.id),
      this.catalog.listProducts({
        collection: undefined,
        roastLevel: product.roast_level ? [product.roast_level as never] : [],
        process: [],
        priceMin: undefined,
        priceMax: undefined,
        inStock: undefined,
        sort: "newest",
        cursor: undefined,
        pageSize: 4
      })
    ]);

    const options = this.groupOptions(optionRows);
    const variants = await this.groupVariants(variantRows);
    const card = this.catalog.mapCard(product);
    const activeBatch = product.active_batch ?? undefined;

    return {
      ...card,
      stockStatus: stockStatus(
        variants.reduce((total, variant) => total + variant.availability.available, 0),
        activeBatch ? new Date(activeBatch.roastDate) : new Date("1970-01-01")
      ),
      activeBatch,
      description: product.description,
      variety: product.variety,
      altitudeM: product.altitude_m,
      seoTitle: product.seo_title,
      seoDescription: product.seo_description,
      options,
      variants,
      images,
      relatedProducts: related.items.filter((item) => item.id !== product.id).slice(0, 4)
    };
  }

  async getVariantAvailability(id: string) {
    const row = await this.catalog.getAvailability(id);
    if (!row) {
      return {
        available: 0,
        status: "sold_out" as const
      };
    }
    const batch = row.batch_id
      ? {
          id: row.batch_id,
          code: row.code ?? "",
          roastDate: row.roast_date ?? "",
          bestBefore: row.best_before ?? ""
        }
      : undefined;
    return {
      available: row.available,
      batch,
      status: stockStatus(row.available, row.roast_date ? new Date(row.roast_date) : new Date("1970-01-01"))
    };
  }

  listCollections() {
    return this.catalog.listCollections();
  }

  async getCollection(slug: string, filters: ProductFilters) {
    const collection = await this.catalog.getCollectionRow(slug);
    if (!collection) {
      throw new DomainError(ErrorCode.NOT_FOUND, "Collection not found", { slug }, 404);
    }
    return {
      ...collection,
      products: await this.catalog.listProducts({ ...filters, collection: slug })
    };
  }

  getFacets(filters: ProductFilters) {
    return this.catalog.getFacets(filters);
  }

  private groupOptions(rows: Awaited<ReturnType<CatalogRepository["getOptions"]>>): ProductOption[] {
    const options = new Map<string, ProductOption>();
    for (const row of rows) {
      const option =
        options.get(row.option_id) ??
        ({
          id: row.option_id,
          name: row.option_name,
          position: row.option_position,
          values: []
        } satisfies ProductOption);
      option.values.push({
        id: row.value_id,
        optionId: row.option_id,
        value: row.value,
        position: row.value_position
      });
      options.set(row.option_id, option);
    }
    return [...options.values()];
  }

  private async groupVariants(
    rows: Awaited<ReturnType<CatalogRepository["getVariants"]>>
  ): Promise<VariantSummary[]> {
    const variants = new Map<string, Omit<VariantSummary, "availability"> & { availability?: VariantSummary["availability"] }>();

    for (const row of rows) {
      const variant =
        variants.get(row.id) ??
        ({
          id: row.id,
          sku: row.sku,
          priceVnd: row.price_vnd,
          compareAtVnd: row.compare_at_vnd,
          weightGram: row.weight_gram,
          isActive: row.is_active,
          optionValues: []
        } satisfies Omit<VariantSummary, "availability">);

      variant.optionValues.push({
        optionId: row.option_id,
        optionName: row.option_name,
        valueId: row.value_id,
        value: row.value
      });
      variants.set(row.id, variant);
    }

    return Promise.all(
      [...variants.values()].map(async (variant) => ({
        ...variant,
        availability: await this.getVariantAvailability(variant.id)
      }))
    );
  }
}
