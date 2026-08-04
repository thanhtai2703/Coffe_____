import { Module } from "@nestjs/common";
import { CartController } from "./cart.controller.js";
import { CartRepository } from "./cart.repository.js";
import { CartService } from "./cart.service.js";

/**
 * Providers only. OrderModule imports this for CartRepository during checkout
 * and must not start answering /v1/cart as a side effect — in Nest a controller
 * travels with the module that declares it, so the HTTP surface is separated
 * into CartHttpModule and loaded by exactly one service.
 */
@Module({
  providers: [CartRepository, CartService],
  exports: [CartService, CartRepository]
})
export class CartModule {}

/** The /v1/cart surface. Loaded only by the service that owns cart routes. */
@Module({
  imports: [CartModule],
  controllers: [CartController]
})
export class CartHttpModule {}
