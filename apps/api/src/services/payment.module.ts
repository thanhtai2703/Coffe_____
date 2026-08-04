import { Module } from "@nestjs/common";
import { HealthModule } from "../modules/health/health.module.js";
import { PaymentHttpModule } from "../modules/payment/payment.module.js";

/**
 * The provider webhook endpoint, which is the source of truth for payment
 * state (ADR 0005). Only this service exposes it — the gateway must route
 * /v1/webhooks here and nowhere else.
 */
@Module({
  imports: [HealthModule.forService(["database", "redis"]), PaymentHttpModule]
})
export class PaymentServiceModule {}
