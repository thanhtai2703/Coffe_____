import { Module } from "@nestjs/common";
import { HealthModule } from "../modules/health/health.module.js";
import { OrderModule } from "../modules/order/order.module.js";

/**
 * Checkout, order history and guest lookup.
 *
 * OrderModule pulls in the cart, inventory and payment *providers* (not their
 * controllers), because creating an order reserves stock, consumes a coupon,
 * writes the order and converts the cart inside a single Postgres transaction.
 * That transaction is why those imports stay in-process: the split is at the
 * HTTP surface, not at the database. Breaking it apart means replacing this
 * import with a saga — see T12.
 */
@Module({
  imports: [HealthModule.forService(["database", "redis"]), OrderModule]
})
export class OrderServiceModule {}
