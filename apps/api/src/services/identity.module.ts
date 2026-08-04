import { Module } from "@nestjs/common";
import { AddressesModule } from "../modules/addresses/addresses.module.js";
import { AuthModule } from "../modules/auth/auth.module.js";
import { HealthModule } from "../modules/health/health.module.js";

/**
 * Registration, login, refresh rotation and saved addresses. Other services do
 * not call this one: access tokens are verified locally from JWT_SECRET, so
 * identity is off the request path for everything except its own routes.
 */
@Module({
  imports: [HealthModule.forService(["database"]), AuthModule, AddressesModule]
})
export class IdentityServiceModule {}
