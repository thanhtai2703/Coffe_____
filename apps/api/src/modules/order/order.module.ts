import { Module } from "@nestjs/common";
import { IdempotencyService } from "../../lib/idempotency.js";
import { CartModule } from "../cart/cart.module.js";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";
import { PaymentModule } from "../payment/payment.module.js";
import { OrderController } from "./order.controller.js";
import { OrderService } from "./order.service.js";

@Module({
  imports: [CartModule, CommerceDataModule, PaymentModule],
  controllers: [OrderController],
  providers: [OrderService, IdempotencyService]
})
export class OrderModule {}
