import { Module } from "@nestjs/common";
import { CartController } from "./cart.controller.js";
import { CartRepository } from "./cart.repository.js";
import { CartService } from "./cart.service.js";

@Module({
  controllers: [CartController],
  providers: [CartRepository, CartService],
  exports: [CartService, CartRepository]
})
export class CartModule {}
