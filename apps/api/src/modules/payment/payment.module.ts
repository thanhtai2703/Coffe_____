import { Module } from "@nestjs/common";
import { JobQueue } from "../../lib/job-queue.js";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";
import { PaymentController } from "./payment.controller.js";
import { PaymentProvider } from "./payment-provider.js";
import { PaymentRepository } from "./payment.repository.js";
import { PaymentService } from "./payment.service.js";

@Module({
  imports: [CommerceDataModule],
  controllers: [PaymentController],
  providers: [PaymentProvider, PaymentRepository, PaymentService, JobQueue],
  exports: [PaymentService, PaymentRepository, PaymentProvider]
})
export class PaymentModule {}
