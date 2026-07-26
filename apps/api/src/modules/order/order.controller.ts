import { Body, Controller, Get, Headers, Param, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { OrderService } from "./order.service.js";

@Controller("orders")
export class OrderController {
  constructor(private readonly orders: OrderService) {}

  @Post()
  async create(
    @Body() body: unknown,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response
  ) {
    const result = await this.orders.create(body, idempotencyKey, request, response);
    response.status(result.code);
    if (result.code === 201) {
      response.setHeader("Location", `/v1/orders/${result.body.order.number}`);
    }
    return result.body;
  }

  @Post("lookup")
  lookup(@Body() body: unknown) {
    return this.orders.lookup(body);
  }

  @Get()
  listMine(@Req() request: Request) {
    return this.orders.listMine(request);
  }

  @Get(":number")
  get(@Param("number") number: string, @Req() request: Request) {
    return this.orders.getForRequest(number, request);
  }
}
