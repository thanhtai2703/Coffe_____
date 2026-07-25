import { Module } from "@nestjs/common";
import { AddressesModule } from "./modules/addresses/addresses.module.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CartModule } from "./modules/cart/cart.module.js";
import { CatalogModule } from "./modules/catalog/catalog.module.js";
import { HealthModule } from "./modules/health/health.module.js";

@Module({
  imports: [HealthModule, CatalogModule, AuthModule, CartModule, AddressesModule]
})
export class AppModule {}
