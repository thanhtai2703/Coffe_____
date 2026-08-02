import { createHmac, timingSafeEqual } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { env } from "../../config/env.js";
import { id } from "../../lib/id.js";

/**
 * Self-contained payment provider that mirrors Stripe's webhook contract
 * (HMAC-signed events over a raw body) without a live network dependency.
 * This lets the webhook handler exercise real signature verification and the
 * exact idempotency/ordering logic Stripe requires. Swapping in the real
 * Stripe SDK later means replacing this class only.
 */

export type ProviderEvent = {
  id: string;
  type: string;
  created: number;
  data: {
    object: {
      id: string; // payment intent id
      orderId: string;
      amountVnd: number;
      status?: string;
      method?: string;
      failureCode?: string;
      failureMessage?: string;
    };
  };
};

export class WebhookSignatureError extends Error {}

@Injectable()
export class PaymentProvider {
  readonly name = "stripe";

  /** Create a payment intent. Returns an id + client secret for the SDK on the client. */
  createPaymentIntent(input: { orderId: string; amountVnd: number; email: string }) {
    const intentId = id("pi");
    const clientSecret = `${intentId}_secret_${id("cs")}`;
    return { id: intentId, clientSecret, amountVnd: input.amountVnd, orderId: input.orderId };
  }

  /** Build the signed header string for an event body (test/simulation helper). */
  signPayload(payload: string, timestamp = Math.floor(Date.now() / 1000)): string {
    const signature = createHmac("sha256", env.PAYMENT_WEBHOOK_SECRET)
      .update(`${timestamp}.${payload}`)
      .digest("hex");
    return `t=${timestamp},v1=${signature}`;
  }

  /**
   * Verify signature over the RAW body and parse the event. Throws on any
   * mismatch — the caller must treat a throw as "reject, do not process".
   */
  constructEvent(rawBody: Buffer | string, signatureHeader: string | undefined): ProviderEvent {
    if (!signatureHeader) throw new WebhookSignatureError("Missing signature");

    const parts = Object.fromEntries(
      signatureHeader.split(",").map((kv) => {
        const [k, v] = kv.split("=");
        return [k, v];
      })
    );
    const timestamp = parts.t;
    const provided = parts.v1;
    if (!timestamp || !provided) throw new WebhookSignatureError("Malformed signature");

    const payload = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
    const expected = createHmac("sha256", env.PAYMENT_WEBHOOK_SECRET)
      .update(`${timestamp}.${payload}`)
      .digest("hex");

    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new WebhookSignatureError("Signature mismatch");
    }

    return JSON.parse(payload) as ProviderEvent;
  }

  createRefund(input: { paymentRef: string; amountVnd: number }) {
    return { id: id("re"), providerRef: input.paymentRef, amountVnd: input.amountVnd, status: "succeeded" as const };
  }

  /**
   * Off-session charge against a saved payment method (Stripe:
   * off_session + confirm). Simulated: a payment method ref that starts with
   * "pm_fail" declines, "pm_expired" reports an expired card — enough to drive
   * dunning tests without a live provider. Real impl passes an idempotency key.
   */
  chargeOffSession(input: {
    paymentMethodRef: string;
    amountVnd: number;
    idempotencyKey: string;
  }):
    | { ok: true; providerRef: string }
    | { ok: false; failureCode: string; failureMessage: string } {
    if (input.paymentMethodRef.startsWith("pm_fail")) {
      return { ok: false, failureCode: "card_declined", failureMessage: "The card was declined." };
    }
    if (input.paymentMethodRef.startsWith("pm_expired")) {
      return { ok: false, failureCode: "expired_card", failureMessage: "The card has expired." };
    }
    return { ok: true, providerRef: id("pi") };
  }
}
