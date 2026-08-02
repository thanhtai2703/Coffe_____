import { Module } from "@nestjs/common";
import { AddressesModule } from "./modules/addresses/addresses.module.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CartModule } from "./modules/cart/cart.module.js";
import { CatalogModule } from "./modules/catalog/catalog.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { InventoryModule } from "./modules/inventory/inventory.module.js";
import { OrderModule } from "./modules/order/order.module.js";
import { PaymentModule } from "./modules/payment/payment.module.js";
import { SubscriptionModule } from "./modules/subscription/subscription.module.js";

@Module({
  imports: [
    HealthModule,
    CatalogModule,
    AuthModule,
    CartModule,
    AddressesModule,
    InventoryModule,
    PaymentModule,
    OrderModule,
    AdminModule,
    SubscriptionModule
  ]
})
export class AppModule {}
