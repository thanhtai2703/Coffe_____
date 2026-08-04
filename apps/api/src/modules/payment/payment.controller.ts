import { Body, Controller, Headers, HttpCode, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { env } from "../../config/env.js";
import { DomainError } from "../../lib/domain-error.js";
import { ErrorCode } from "@rangxay/contracts";
import type { ProviderEvent } from "./payment-provider.js";
import { PaymentService } from "./payment.service.js";

@Controller()
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Post("webhooks/stripe")
  @HttpCode(200)
  async webhook(@Req() request: Request, @Headers("stripe-signature") signature: string | undefined) {
    // Needs the RAW body (rawBody: true is enabled in bootstrap.ts) so the HMAC
    // matches exactly what the provider signed. A JSON-parsed body would not.
    const raw = (request as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(request.body));
    return this.payments.handleWebhook(raw, signature);
  }

  /**
   * Dev-only helper to drive the payment through to `paid` without a real
   * provider. Signs a provider event and feeds it through the exact webhook
   * path, so nothing about the paid-status transition is bypassed.
   */
  @Post("payments/simulate")
  @HttpCode(200)
  async simulate(@Body() body: { orderId?: string; paymentRef?: string; type?: string; amountVnd?: number }) {
    if (env.NODE_ENV === "production") {
      throw new DomainError(ErrorCode.FORBIDDEN, "Not available in production", undefined, 403);
    }
    if (!body.orderId || !body.paymentRef) {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, "orderId and paymentRef are required", undefined, 400);
    }
    const event: ProviderEvent = {
      id: `evt_sim_${Date.now()}`,
      type: body.type ?? "payment_intent.succeeded",
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: body.paymentRef,
          orderId: body.orderId,
          amountVnd: body.amountVnd ?? 0,
          method: "card"
        }
      }
    };
    const { payload, signature } = this.payments.simulateEvent(event);
    return this.payments.handleWebhook(Buffer.from(payload), signature);
  }
}
