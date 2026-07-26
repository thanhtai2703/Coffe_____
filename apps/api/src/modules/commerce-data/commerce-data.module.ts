import { Module } from "@nestjs/common";
import { Clock, SystemClock } from "../../lib/clock.js";
import { InventoryRepository } from "../inventory/inventory.repository.js";
import { OrderRepository } from "../order/order.repository.js";

/**
 * Shared data-access providers used by both the order and payment modules.
 * Extracting the repositories here keeps order/payment free of a circular
 * module dependency: OrderService creates payment intents (Payment), and the
 * webhook handler mutates orders (Order). Both depend on this instead.
 */
@Module({
  providers: [
    OrderRepository,
    InventoryRepository,
    { provide: Clock, useClass: SystemClock }
  ],
  exports: [OrderRepository, InventoryRepository, Clock]
})
export class CommerceDataModule {}
