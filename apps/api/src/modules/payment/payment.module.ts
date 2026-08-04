import { Module } from "@nestjs/common";
import { JobQueue } from "../../lib/job-queue.js";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";
import { PaymentController } from "./payment.controller.js";
import { PaymentProvider } from "./payment-provider.js";
import { PaymentRepository } from "./payment.repository.js";
import { PaymentService } from "./payment.service.js";

/**
 * Providers only — imported by order, subscription and admin, which create
 * payment intents and refunds without owning the webhook endpoint. See
 * CartModule for why the controller is separated out.
 */
@Module({
  imports: [CommerceDataModule],
  providers: [PaymentProvider, PaymentRepository, PaymentService, JobQueue],
  exports: [PaymentService, PaymentRepository, PaymentProvider]
})
export class PaymentModule {}

/**
 * The /v1/webhooks and /v1/payments surface. Exactly one service may load this:
 * the provider posts each event to a single URL, and the handler's dedupe logic
 * assumes it is the only writer reacting to it.
 */
@Module({
  imports: [PaymentModule],
  controllers: [PaymentController]
})
export class PaymentHttpModule {}
