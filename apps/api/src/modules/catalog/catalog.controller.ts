import { Controller, Get, Param, Query } from "@nestjs/common";
import { parseProductFilters } from "@rangxay/contracts";
import { CatalogService } from "./catalog.service.js";

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get("products")
  listProducts(@Query() query: Record<string, string | string[] | undefined>) {
    return this.catalog.listProducts(parseProductFilters(query));
  }

  @Get("search")
  search(@Query("q") q: string) {
    return this.catalog.search(q ?? "");
  }

  @Get("products/:slug")
  getProduct(@Param("slug") slug: string) {
    return this.catalog.getProduct(slug);
  }

  @Get("variants/:id/availability")
  getVariantAvailability(@Param("id") id: string) {
    return this.catalog.getVariantAvailability(id);
  }

  @Get("collections")
  listCollections() {
    return this.catalog.listCollections();
  }

  @Get("collections/:slug")
  getCollection(
    @Param("slug") slug: string,
    @Query() query: Record<string, string | string[] | undefined>
  ) {
    return this.catalog.getCollection(slug, parseProductFilters(query));
  }

  @Get("facets")
  getFacets(@Query() query: Record<string, string | string[] | undefined>) {
    return this.catalog.getFacets(parseProductFilters(query));
  }
}
