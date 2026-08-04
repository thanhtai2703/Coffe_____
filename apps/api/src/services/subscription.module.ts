import { Module } from "@nestjs/common";
import { HealthModule } from "../modules/health/health.module.js";
import { SubscriptionHttpModule } from "../modules/subscription/subscription.module.js";

/**
 * Customer subscription actions: subscribe, skip, pause, resume, reschedule,
 * change items, cancel. Recurring billing itself runs in the worker, not here.
 */
@Module({
  imports: [HealthModule.forService(["database", "redis"]), SubscriptionHttpModule]
})
export class SubscriptionServiceModule {}
