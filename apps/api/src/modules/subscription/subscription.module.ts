import { Module } from "@nestjs/common";
import { JobQueue } from "../../lib/job-queue.js";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";
import { PaymentModule } from "../payment/payment.module.js";
import { SubscriptionBillingService } from "./subscription-billing.service.js";
import { SubscriptionController } from "./subscription.controller.js";
import { SubscriptionCycleService } from "./subscription-cycle.service.js";
import { SubscriptionRepository } from "./subscription.repository.js";
import { SubscriptionService } from "./subscription.service.js";

@Module({
  imports: [CommerceDataModule, PaymentModule],
  controllers: [SubscriptionController],
  providers: [
    SubscriptionRepository,
    SubscriptionCycleService,
    SubscriptionService,
    SubscriptionBillingService,
    JobQueue
  ],
  exports: [SubscriptionBillingService, SubscriptionCycleService, SubscriptionRepository]
})
export class SubscriptionModule {}
