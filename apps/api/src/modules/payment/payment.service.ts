import { Injectable } from "@nestjs/common";
import type { OrderStatus } from "@rangxay/contracts";
import type { TransactionSql } from "postgres";
import { sqlClient as sql } from "../../db/client.js";
import { assertTransition } from "../../lib/order-state-machine.js";
import { id } from "../../lib/id.js";
import { JobQueue } from "../../lib/job-queue.js";
import { InventoryRepository } from "../inventory/inventory.repository.js";
import { OrderRepository } from "../order/order.repository.js";
import { PaymentProvider, WebhookSignatureError, type ProviderEvent } from "./payment-provider.js";
import { PaymentRepository, type LockedOrder } from "./payment.repository.js";

@Injectable()
export class PaymentService {
  constructor(
    private readonly provider: PaymentProvider,
    private readonly payments: PaymentRepository,
    private readonly orders: OrderRepository,
    private readonly inventory: InventoryRepository,
    private readonly queue: JobQueue
  ) {}

  async createIntent(input: { orderId: string; amountVnd: number; email: string }) {
    const intent = this.provider.createPaymentIntent(input);
    await this.payments.createPayment({
      id: id("pay"),
      orderId: input.orderId,
      provider: this.provider.name,
      providerRef: intent.id,
      amountVnd: input.amountVnd
    });
    return {
      id: intent.id,
      clientSecret: intent.clientSecret,
      amountVnd: intent.amountVnd,
      provider: this.provider.name
    };
  }

  /**
   * Webhook is the source of truth. Order never moves to `paid` via a client
   * callback — only here. Solves the 5 webhook problems:
   *   1. signature verification over the raw body
   *   2. idempotency via UNIQUE(provider, provider_event_id)
   *   3. processing inside a transaction with the order row locked
   *   4. side effects enqueued OUTSIDE the transaction
   *   5. out-of-order delivery handled by order-independent, idempotent handlers
   */
  async handleWebhook(rawBody: Buffer, signature: string | undefined): Promise<{ received: true }> {
    // Problem 1: verify signature. On failure log and 200 (don't reveal why).
    let event: ProviderEvent;
    try {
      event = this.provider.constructEvent(rawBody, signature);
    } catch (err) {
      if (err instanceof WebhookSignatureError) {
        await this.payments
          .recordEvent({
            provider: this.provider.name,
            providerEventId: `invalid_${id("evt")}`,
            type: "invalid_signature",
            payload: { raw: rawBody.toString("utf8").slice(0, 2000) },
            signatureOk: false
          })
          .catch(() => undefined);
        return { received: true };
      }
      throw err;
    }

    // Problem 2: DB-level duplicate guard. Second delivery of the same event id
    // inserts nothing and we short-circuit.
    const isNew = await this.payments.recordEvent({
      provider: this.provider.name,
      providerEventId: event.id,
      type: event.type,
      payload: event,
      signatureOk: true
    });
    if (!isNew) return { received: true };

    const orderId = event.data.object.orderId;
    const sideEffects: Array<() => Promise<void>> = [];

    // Problem 3: transaction with the order row locked.
    try {
      await sql.begin(async (tx) => {
        const order = await this.payments.lockOrder(tx, orderId);
        if (!order) return; // unknown order — recorded, nothing to do.

        switch (event.type) {
          case "payment_intent.succeeded":
            await this.onPaid(tx, order, event, sideEffects);
            break;
          case "payment_intent.payment_failed":
            await this.onFailed(tx, order, event, sideEffects);
            break;
          case "charge.refunded":
            await this.onRefunded(tx, order, event, sideEffects);
            break;
          default:
            break; // recorded, not acted on
        }
      });
      await this.payments.markEventProcessed(this.provider.name, event.id);
    } catch (err) {
      await this.payments.markEventError(this.provider.name, event.id, String(err));
      throw err; // 500 → provider retries
    }

    // Problem 4: run side effects (enqueue jobs) after commit.
    for (const effect of sideEffects) await effect();

    return { received: true };
  }

  private async onPaid(
    tx: TransactionSql,
    order: LockedOrder,
    event: ProviderEvent,
    sideEffects: Array<() => Promise<void>>
  ): Promise<void> {
    // Problem 5: idempotent + order-independent.
    if (order.status === "paid" || order.status === "processing") return; // already handled

    if (order.status === "cancelled" || order.status === "expired") {
      // Payment arrived after the order was cancelled/expired: auto-refund.
      await this.orders.appendEvent(tx, {
        orderId: order.id,
        type: "payment_after_cancel",
        actorType: "webhook",
        payload: { eventId: event.id }
      });
      sideEffects.push(() =>
        this.queue.enqueue("auto-refund", { orderId: order.id, reason: "order_already_cancelled" })
      );
      return;
    }

    assertTransition(order.status, "paid");
    await this.payments.setOrderStatus(tx, order.id, "paid", { placed: true });
    await this.inventory.commitForOrder(tx, order.id); // held → committed
    await this.payments.markPaymentSucceeded(tx, {
      orderId: order.id,
      providerRef: event.data.object.id,
      method: event.data.object.method ?? "card"
    });
    await this.payments.depleteBatchesForOrder(tx, order.id);
    await this.orders.appendEvent(tx, {
      orderId: order.id,
      type: "paid",
      fromStatus: order.status,
      toStatus: "paid",
      actorType: "webhook",
      payload: { eventId: event.id, paymentRef: event.data.object.id }
    });

    sideEffects.push(async () => {
      const newlyQueued = await this.payments.recordSentEmail(order.id, "order_confirmation", id("eml"));
      if (newlyQueued) await this.queue.enqueue("send-order-confirmation", { orderId: order.id });
    });
  }

  private async onFailed(
    tx: TransactionSql,
    order: LockedOrder,
    event: ProviderEvent,
    sideEffects: Array<() => Promise<void>>
  ): Promise<void> {
    if (order.status !== "awaiting_payment") return; // ignore late/duplicate failures

    assertTransition(order.status, "payment_failed");
    await this.payments.setOrderStatus(tx, order.id, "payment_failed");
    await this.payments.markPaymentFailed(tx, {
      orderId: order.id,
      failureCode: event.data.object.failureCode ?? "card_declined",
      failureMessage: event.data.object.failureMessage ?? "Payment failed"
    });
    await this.orders.appendEvent(tx, {
      orderId: order.id,
      type: "payment_failed",
      fromStatus: order.status,
      toStatus: "payment_failed",
      actorType: "webhook",
      payload: { eventId: event.id }
    });

    sideEffects.push(async () => {
      const newlyQueued = await this.payments.recordSentEmail(order.id, "payment_failed", id("eml"));
      if (newlyQueued) await this.queue.enqueue("send-payment-failed", { orderId: order.id });
    });
  }

  private async onRefunded(
    tx: TransactionSql,
    order: LockedOrder,
    event: ProviderEvent,
    sideEffects: Array<() => Promise<void>>
  ): Promise<void> {
    const amount = event.data.object.amountVnd;
    if (amount <= 0) return;
    if (order.refunded_vnd >= order.total_vnd) return; // fully refunded already

    const payment = await this.payments.findPaymentForOrder(order.id);
    if (!payment) return;

    const remaining = order.total_vnd - order.refunded_vnd;
    const refundVnd = Math.min(amount, remaining);

    await this.payments.insertRefund(tx, {
      id: id("ref"),
      orderId: order.id,
      paymentId: payment.id,
      providerRef: event.data.object.id,
      amountVnd: refundVnd,
      reason: "webhook",
      createdBy: null
    });
    await this.payments.addRefundedAmount(tx, order.id, refundVnd);

    const nextStatus: OrderStatus = refundVnd >= remaining ? "refunded" : "partially_refunded";
    // Only some source states may transition; guard so a shipped/paid order is legal.
    if (order.status !== nextStatus) {
      assertTransition(order.status, nextStatus);
      await this.payments.setOrderStatus(tx, order.id, nextStatus);
    }
    await this.orders.appendEvent(tx, {
      orderId: order.id,
      type: "refunded",
      fromStatus: order.status,
      toStatus: nextStatus,
      actorType: "webhook",
      payload: { eventId: event.id, amountVnd: refundVnd }
    });

    sideEffects.push(async () => {
      const newlyQueued = await this.payments.recordSentEmail(order.id, `refund_${event.id}`, id("eml"));
      if (newlyQueued) await this.queue.enqueue("send-refund", { orderId: order.id, amountVnd: refundVnd });
    });
  }

  /** Simulate a signed provider event — used by the checkout demo + tests. */
  simulateEvent(event: ProviderEvent) {
    const payload = JSON.stringify(event);
    return { payload, signature: this.provider.signPayload(payload) };
  }
}
