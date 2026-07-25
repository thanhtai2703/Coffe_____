import { Body, Controller, Delete, Get, Param, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { CartService } from "./cart.service.js";

@Controller("cart")
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  getCart(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.cart.getCart(request, response);
  }

  @Post("items")
  addItem(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.cart.addItem(body, request, response);
  }

  @Patch("items/:id")
  updateItem(
    @Param("id") itemId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response
  ) {
    return this.cart.updateItem(itemId, body, request, response);
  }

  @Delete("items/:id")
  deleteItem(@Param("id") itemId: string, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.cart.deleteItem(itemId, request, response);
  }

  @Delete()
  clear(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.cart.clear(request, response);
  }

  @Post("merge")
  merge(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.cart.merge(request, response);
  }
}
