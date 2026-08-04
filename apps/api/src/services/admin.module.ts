import { Module } from "@nestjs/common";
import { AdminModule } from "../modules/admin/admin.module.js";
import { HealthModule } from "../modules/health/health.module.js";

/**
 * Every /v1/admin route: dashboard, orders, fulfilment, refunds, products,
 * batches, inventory, coupons, staff, audit, subscriptions.
 *
 * AdminModule imports the payment and subscription providers because refunds
 * and admin subscription actions reuse that logic — the controllers stay with
 * their own services, so nothing here is served twice.
 */
@Module({
  imports: [HealthModule.forService(["database", "redis"]), AdminModule]
})
export class AdminServiceModule {}
