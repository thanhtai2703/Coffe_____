import { Module } from "@nestjs/common";
import { JobQueue } from "../../lib/job-queue.js";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";
import { PaymentModule } from "../payment/payment.module.js";
import { SubscriptionBillingService } from "./subscription-billing.service.js";
import { SubscriptionController } from "./subscription.controller.js";
import { SubscriptionCycleService } from "./subscription-cycle.service.js";
import { SubscriptionRepository } from "./subscription.repository.js";
import { SubscriptionService } from "./subscription.service.js";

/**
 * Providers only — imported by AdminModule (admin subscription views) and by
 * the worker, which runs the billing sweep without serving customer routes.
 * SubscriptionService is exported so SubscriptionHttpModule can inject it.
 */
@Module({
  imports: [CommerceDataModule, PaymentModule],
  providers: [
    SubscriptionRepository,
    SubscriptionCycleService,
    SubscriptionService,
    SubscriptionBillingService,
    JobQueue
  ],
  exports: [
    SubscriptionBillingService,
    SubscriptionCycleService,
    SubscriptionRepository,
    SubscriptionService
  ]
})
export class SubscriptionModule {}

/** The customer-facing /v1/subscriptions surface. Admin routes live in AdminModule. */
@Module({
  imports: [SubscriptionModule],
  controllers: [SubscriptionController]
})
export class SubscriptionHttpModule {}
