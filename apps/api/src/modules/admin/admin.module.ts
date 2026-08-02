import { Module } from "@nestjs/common";
import { JobQueue } from "../../lib/job-queue.js";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";
import { PaymentModule } from "../payment/payment.module.js";
import { SubscriptionModule } from "../subscription/subscription.module.js";
import { AdminCatalogRepository } from "./admin-catalog.repository.js";
import { AdminCatalogService } from "./admin-catalog.service.js";
import { AdminCouponsService } from "./admin-coupons.service.js";
import { AdminDashboardService } from "./admin-dashboard.service.js";
import { AdminOrdersRepository } from "./admin-orders.repository.js";
import { AdminOrdersService } from "./admin-orders.service.js";
import { AdminStaffService } from "./admin-staff.service.js";
import { AdminSubscriptionsService } from "./admin-subscriptions.service.js";
import { AdminController } from "./admin.controller.js";
import { AuditService } from "./audit.service.js";

@Module({
  imports: [CommerceDataModule, PaymentModule, SubscriptionModule],
  controllers: [AdminController],
  providers: [
    AdminOrdersRepository,
    AdminOrdersService,
    AdminCatalogRepository,
    AdminCatalogService,
    AdminCouponsService,
    AdminDashboardService,
    AdminStaffService,
    AdminSubscriptionsService,
    AuditService,
    JobQueue
  ]
})
export class AdminModule {}
