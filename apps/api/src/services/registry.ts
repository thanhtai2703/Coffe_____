import type { Type } from "@nestjs/common";
import { AppModule } from "../app.module.js";
import type { HttpServiceName } from "../config/services.js";
import { AdminServiceModule } from "./admin.module.js";
import { CartServiceModule } from "./cart.module.js";
import { CatalogServiceModule } from "./catalog.module.js";
import { IdentityServiceModule } from "./identity.module.js";
import { OrderServiceModule } from "./order.module.js";
import { PaymentServiceModule } from "./payment.module.js";
import { SubscriptionServiceModule } from "./subscription.module.js";

/**
 * Name → root module. `main.ts` reads SERVICE_NAME and looks the process up
 * here, so one image can boot as any service without a per-service entrypoint.
 * Dedicated entrypoints come in T4; this keeps the two in sync by construction.
 */
export const SERVICE_MODULES: Record<HttpServiceName, Type<unknown>> = {
  monolith: AppModule,
  catalog: CatalogServiceModule,
  identity: IdentityServiceModule,
  cart: CartServiceModule,
  order: OrderServiceModule,
  payment: PaymentServiceModule,
  subscription: SubscriptionServiceModule,
  admin: AdminServiceModule
};
