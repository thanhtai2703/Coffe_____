import { Injectable } from "@nestjs/common";
import {
  createBatchSchema,
  createProductSchema,
  ErrorCode,
  generateSku,
  slugify,
  updateAllocationSchema,
  updateProductSchema,
  updateVariantSchema,
  uniqueSlug,
  type AuthUser
} from "@rangxay/contracts";
import type { Request } from "express";
import { sqlClient as sql } from "../../db/client.js";
import { DomainError } from "../../lib/domain-error.js";
import { id } from "../../lib/id.js";
import { revalidateTag } from "../../lib/revalidate.js";
import { AdminCatalogRepository } from "./admin-catalog.repository.js";
import { AuditService } from "./audit.service.js";

@Injectable()
export class AdminCatalogService {
  constructor(
    private readonly repo: AdminCatalogRepository,
    private readonly audit: AuditService
  ) {}

  listProducts() {
    return this.repo.listProductsAdmin();
  }

  async createProduct(body: unknown, actor: AuthUser, request: Request) {
    const input = createProductSchema.parse(body);
    const taken = await this.repo.takenSlugs();
    const slug = input.slug ? uniqueSlug(input.slug, taken) : uniqueSlug(input.name, taken);
    const productId = id("prd");

    // Map option value labels to their generated ids so variants can reference them.
    const valueIdByLabel = new Map<string, string>();

    await sql.begin(async (tx) => {
      await this.repo.insertProduct(tx, {
        id: productId,
        slug,
        name: input.name,
        description: input.description,
        status: input.status,
        origin: input.origin ?? null,
        process: input.process ?? null,
        roastLevel: input.roastLevel ?? null,
        variety: input.variety ?? null,
        altitudeM: input.altitudeM ?? null,
        tastingNotes: input.tastingNotes,
        seoTitle: input.seoTitle ?? null,
        seoDescription: input.seoDescription ?? null
      });

      for (const [optIndex, option] of input.options.entries()) {
        const optionId = id("opt");
        await this.repo.insertOption(tx, { id: optionId, productId, name: option.name, position: optIndex });
        for (const [valIndex, value] of option.values.entries()) {
          const valueId = id("pov");
          await this.repo.insertOptionValue(tx, { id: valueId, optionId, value, position: valIndex });
          valueIdByLabel.set(`${option.name}:${value}`, valueId);
        }
      }

      for (const [vIndex, variant] of input.variants.entries()) {
        const optionValueIds = variant.optionValues
          .map((label) => valueIdByLabel.get(label))
          .filter((v): v is string => Boolean(v));
        await this.repo.insertVariant(tx, {
          id: id("var"),
          productId,
          sku: variant.sku,
          priceVnd: variant.priceVnd,
          weightGram: variant.weightGram,
          position: vIndex,
          optionValueIds
        });
      }

      await this.audit.log(
        { actor, action: "product.create", entityType: "product", entityId: productId, after: { name: input.name, slug }, request },
        tx
      );
    });

    await revalidateTag("products");
    return this.repo.getProduct(productId);
  }

  async updateProduct(productId: string, body: unknown, actor: AuthUser, request: Request) {
    const input = updateProductSchema.parse(body);
    const before = await this.repo.getProduct(productId);
    if (!before) throw new DomainError(ErrorCode.NOT_FOUND, "Product not found", { productId }, 404);

    const fields: Record<string, unknown> = {};
    if (input.name !== undefined) fields.name = input.name;
    if (input.description !== undefined) fields.description = input.description;
    if (input.status !== undefined) fields.status = input.status;
    if (input.origin !== undefined) fields.origin = input.origin;
    if (input.process !== undefined) fields.process = input.process;
    if (input.roastLevel !== undefined) fields.roast_level = input.roastLevel;
    if (input.variety !== undefined) fields.variety = input.variety;
    if (input.altitudeM !== undefined) fields.altitude_m = input.altitudeM;
    if (input.tastingNotes !== undefined) fields.tasting_notes = input.tastingNotes;
    if (input.seoTitle !== undefined) fields.seo_title = input.seoTitle;
    if (input.seoDescription !== undefined) fields.seo_description = input.seoDescription;

    await sql.begin(async (tx) => {
      await this.repo.updateProduct(tx, productId, fields);
      await this.audit.log(
        { actor, action: "product.update", entityType: "product", entityId: productId, before, after: fields, request },
        tx
      );
    });

    await revalidateTag("products");
    await revalidateTag(`product:${before.slug}`);
    return this.repo.getProduct(productId);
  }

  /**
   * Update a variant. Price changes require the `products.price` permission
   * (enforced at the controller). A sold variant may be deactivated but never
   * removed — see updateProduct guardrails.
   */
  async updateVariant(variantId: string, body: unknown, actor: AuthUser, request: Request) {
    const input = updateVariantSchema.parse(body);
    const before = await this.repo.getVariant(variantId);
    if (!before) throw new DomainError(ErrorCode.NOT_FOUND, "Variant not found", { variantId }, 404);

    const fields: Record<string, unknown> = {};
    let cartWarning: number | undefined;
    if (input.priceVnd !== undefined && input.priceVnd !== before.price_vnd) {
      fields.price_vnd = input.priceVnd;
      cartWarning = await this.repo.cartsContainingVariant(variantId);
    }
    if (input.isActive !== undefined) fields.is_active = input.isActive;

    await sql.begin(async (tx) => {
      await this.repo.updateVariant(tx, variantId, fields);
      await this.audit.log(
        { actor, action: "variant.update", entityType: "variant", entityId: variantId, before, after: fields, request },
        tx
      );
    });

    const slug = await this.repo.productSlug(before.product_id);
    if (slug) await revalidateTag(`product:${slug}`);
    await revalidateTag("products");
    return { variantId, cartsAffected: cartWarning ?? 0 };
  }

  // ----- batches -----

  listBatches() {
    return this.repo.listBatches();
  }

  async createBatch(body: unknown, actor: AuthUser, request: Request) {
    const input = createBatchSchema.parse(body);
    const batchId = id("bat");

    await sql.begin(async (tx) => {
      await this.repo.insertBatch(tx, {
        id: batchId,
        code: input.code,
        productId: input.productId,
        roastDate: input.roastDate,
        bestBefore: input.bestBefore,
        note: input.note ?? null,
        status: input.status
      });
      for (const [index, alloc] of input.allocations.entries()) {
        await this.repo.insertAllocation(tx, {
          id: `ba_${batchId}_${index}`,
          batchId,
          variantId: alloc.variantId,
          quantity: alloc.quantity
        });
      }
      await this.audit.log(
        { actor, action: "batch.create", entityType: "batch", entityId: batchId, after: { code: input.code }, request },
        tx
      );
    });

    await revalidateTag("products");
    return { id: batchId };
  }

  /**
   * Adjust an allocation quantity. Allowed to increase, or decrease only down to
   * the amount already sold/held — never below claimed stock.
   */
  async updateAllocation(allocationId: string, body: unknown, actor: AuthUser, request: Request) {
    const input = updateAllocationSchema.parse(body);
    const alloc = await this.repo.getAllocation(allocationId);
    if (!alloc) throw new DomainError(ErrorCode.NOT_FOUND, "Allocation not found", { allocationId }, 404);

    const claimed = await this.repo.claimedForAllocation(alloc.variant_id, alloc.batch_id);
    if (input.quantity < claimed) {
      throw new DomainError(
        ErrorCode.VALIDATION_FAILED,
        `Cannot reduce below ${claimed} already sold/held`,
        { allocationId, requested: input.quantity, claimed },
        422
      );
    }

    await this.repo.setAllocationQuantity(allocationId, input.quantity);
    await this.audit.log({
      actor,
      action: "allocation.update",
      entityType: "allocation",
      entityId: allocationId,
      before: { quantity: alloc.quantity },
      after: { quantity: input.quantity },
      request
    });
    await revalidateTag("products");
    return { allocationId, quantity: input.quantity };
  }

  async depleteBatch(batchId: string, actor: AuthUser, request: Request) {
    await this.repo.setBatchStatus(batchId, "depleted");
    await this.audit.log({ actor, action: "batch.deplete", entityType: "batch", entityId: batchId, request });
    await revalidateTag("products");
    return { id: batchId, status: "depleted" };
  }

  // ----- inventory -----

  inventory() {
    return this.repo.inventory();
  }

  suggestSku(productCode: string, optionValues: string[]) {
    return { sku: generateSku(productCode, optionValues) };
  }

  suggestSlug(name: string) {
    return { slug: slugify(name) };
  }
}
