import { Module } from "@nestjs/common";
import { CartHttpModule } from "../modules/cart/cart.module.js";
import { HealthModule } from "../modules/health/health.module.js";

/** Guest and customer carts, including the login merge. */
@Module({
  imports: [HealthModule.forService(["database"]), CartHttpModule]
})
export class CartServiceModule {}
