import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { SubscriptionService } from "./subscription.service.js";

@Controller("subscriptions")
export class SubscriptionController {
  constructor(private readonly subs: SubscriptionService) {}

  @Post()
  create(@Body() body: unknown, @Req() request: Request) {
    return this.subs.create(body, request);
  }

  @Get()
  listMine(@Req() request: Request) {
    return this.subs.listMine(request);
  }

  @Get(":id")
  detail(@Param("id") id: string, @Req() request: Request) {
    return this.subs.detail(id, request);
  }

  @Post(":id/skip")
  skip(@Param("id") id: string, @Req() request: Request) {
    return this.subs.skipNext(id, request);
  }

  @Post(":id/pause")
  pause(@Param("id") id: string, @Req() request: Request) {
    return this.subs.pause(id, request);
  }

  @Post(":id/resume")
  resume(@Param("id") id: string, @Req() request: Request) {
    return this.subs.resume(id, request);
  }

  @Post(":id/items")
  changeItems(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.subs.changeItems(id, body, request);
  }

  @Post(":id/reschedule")
  reschedule(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.subs.reschedule(id, body, request);
  }

  @Post(":id/cancel")
  cancel(@Param("id") id: string, @Body() body: unknown, @Req() request: Request) {
    return this.subs.cancel(id, body, request);
  }

  @Post(":id/payment-method")
  updatePaymentMethod(@Param("id") id: string, @Body() body: { paymentMethodRef?: string }, @Req() request: Request) {
    return this.subs.updatePaymentMethod(id, body, request);
  }
}
