import { Module } from "@nestjs/common";
import { CatalogModule } from "../modules/catalog/catalog.module.js";
import { HealthModule } from "../modules/health/health.module.js";

/**
 * Products, collections, facets, search. Read-only, no dependency on any other
 * service, and no queue — so Redis being down must not take it out of rotation.
 */
@Module({
  imports: [HealthModule.forService(["database"]), CatalogModule]
})
export class CatalogServiceModule {}
