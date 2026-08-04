import { Module } from "@nestjs/common";
import { AddressesModule } from "./modules/addresses/addresses.module.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CartHttpModule } from "./modules/cart/cart.module.js";
import { CatalogModule } from "./modules/catalog/catalog.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { InventoryModule } from "./modules/inventory/inventory.module.js";
import { OrderModule } from "./modules/order/order.module.js";
import { PaymentHttpModule } from "./modules/payment/payment.module.js";
import { SubscriptionHttpModule } from "./modules/subscription/subscription.module.js";

/**
 * Every module in one process — the default, and what the worker loads.
 * The per-service subsets live in `services/`. Cart, payment and subscription
 * are imported through their *Http variants so the monolith keeps serving the
 * routes their core modules no longer declare.
 */
@Module({
  imports: [
    HealthModule.forService(["database", "redis"]),
    CatalogModule,
    AuthModule,
    CartHttpModule,
    AddressesModule,
    InventoryModule,
    PaymentHttpModule,
    OrderModule,
    AdminModule,
    SubscriptionHttpModule
  ]
})
export class AppModule {}
