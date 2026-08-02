import { Injectable } from "@nestjs/common";
import {
  adminOrderFiltersSchema,
  computeRefund,
  createFulfillmentSchema,
  ErrorCode,
  orderNoteSchema,
  refundSchema,
  type AuthUser,
  type OrderStatus,
  type RefundLineInput
} from "@rangxay/contracts";
import type { Request } from "express";
import { sqlClient as sql } from "../../db/client.js";
import { DomainError } from "../../lib/domain-error.js";
import { id } from "../../lib/id.js";
import { JobQueue } from "../../lib/job-queue.js";
import { assertTransition } from "../../lib/order-state-machine.js";
import { OrderRepository } from "../order/order.repository.js";
import { PaymentProvider } from "../payment/payment-provider.js";
import { PaymentRepository } from "../payment/payment.repository.js";
import { AdminOrdersRepository } from "./admin-orders.repository.js";
import { AuditService } from "./audit.service.js";

@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly repo: AdminOrdersRepository,
    private readonly orders: OrderRepository,
    private readonly payments: PaymentRepository,
    private readonly provider: PaymentProvider,
    private readonly audit: AuditService,
    private readonly queue: JobQueue
  ) {}

  list(query: unknown) {
    return this.repo.list(adminOrderFiltersSchema.parse(query));
  }

  async detail(number: string) {
    const order = await this.orders.findByNumber(number);
    if (!order) throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);
    const [base, notes, fulfillments] = await Promise.all([
      this.orders.toResponse(order, true),
      this.repo.loadNotes(order.id),
      this.repo.loadFulfillments(order.id)
    ]);
    return {
      ...base,
      notes: notes.map((n) => ({
        id: n.id,
        authorEmail: n.author_email,
        body: n.body,
        isInternal: n.is_internal,
        createdAt: n.created_at.toISOString()
      })),
      fulfillments: fulfillments.map((f) => ({
        id: f.id,
        carrier: f.carrier,
        trackingCode: f.tracking_code,
        status: f.status,
        createdAt: f.created_at.toISOString()
      }))
    };
  }

  async fulfill(number: string, body: unknown, actor: AuthUser, request: Request) {
    const input = createFulfillmentSchema.parse(body);
    const order = await this.orders.findByNumber(number);
    if (!order) throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);

    await sql.begin(async (tx) => {
      const fulfillmentId = id("ful");
      await this.repo.createFulfillment(tx, {
        id: fulfillmentId,
        orderId: order.id,
        carrier: input.carrier,
        trackingCode: input.trackingCode ?? null,
        trackingUrl: input.trackingCode ? trackingUrl(input.carrier, input.trackingCode) : null,
        createdBy: actor.id,
        items: input.items
      });

      // paid/processing → shipped is a legal transition; move if not already past.
      if (order.status === "paid" || order.status === "processing") {
        const from: OrderStatus = order.status;
        if (from === "paid") {
          assertTransition(from, "processing");
          await this.repo.setStatus(tx, order.id, "processing");
          await this.orders.appendEvent(tx, {
            orderId: order.id,
            type: "processing",
            fromStatus: from,
            toStatus: "processing",
            actorType: "staff",
            actorId: actor.id
          });
        }
        assertTransition("processing", "shipped");
        await this.repo.setStatus(tx, order.id, "shipped");
        await this.orders.appendEvent(tx, {
          orderId: order.id,
          type: "shipped",
          fromStatus: "processing",
          toStatus: "shipped",
          actorType: "staff",
          actorId: actor.id,
          payload: { fulfillmentId, carrier: input.carrier, trackingCode: input.trackingCode }
        });
      }

      await this.audit.log(
        {
          actor,
          action: "order.fulfill",
          entityType: "order",
          entityId: order.id,
          after: { carrier: input.carrier, trackingCode: input.trackingCode },
          request
        },
        tx
      );
    });

    await this.queue.enqueue("send-order-confirmation", { orderId: order.id, type: "shipped" });
    return this.detail(number);
  }

  async refund(number: string, body: unknown, actor: AuthUser, request: Request) {
    const input = refundSchema.parse(body);
    const order = await this.orders.findByNumber(number);
    if (!order) throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);

    const items = await this.repo.loadItemsForRefund(order.id);
    const byId = new Map(items.map((i) => [i.id, i]));

    const lines: RefundLineInput[] = input.items.map((req) => {
      const item = byId.get(req.orderItemId);
      if (!item) throw new DomainError(ErrorCode.NOT_FOUND, "Order item not found", { orderItemId: req.orderItemId }, 404);
      return {
        orderItemId: item.id,
        lineTotalVnd: item.line_total_vnd,
        quantity: item.quantity,
        alreadyRefundedQty: item.refunded_qty,
        refundQty: req.quantity
      };
    });

    const computed = computeRefund(lines);
    if (!computed.ok) {
      const status = computed.error === "over_quantity" ? 422 : 422;
      throw new DomainError(ErrorCode.VALIDATION_FAILED, `Refund invalid: ${computed.error}`, { error: computed.error }, status);
    }

    const shippingRefund = input.refundShipping ? order.shipping_vnd : 0;
    const amountVnd = computed.itemsAmountVnd + shippingRefund;

    // Validate: order.refunded_vnd + amount <= order.total_vnd
    if (order.refunded_vnd + amountVnd > order.total_vnd) {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, "Refund exceeds order total", {
        refunded: order.refunded_vnd,
        amount: amountVnd,
        total: order.total_vnd
      }, 422);
    }

    const payment = await this.payments.findPaymentForOrder(order.id);
    if (!payment) throw new DomainError(ErrorCode.CONFLICT, "No payment to refund", undefined, 409);

    // Call the provider refund OUTSIDE the DB transaction (network call).
    const providerRefund = this.provider.createRefund({
      paymentRef: payment.provider_ref ?? payment.id,
      amountVnd
    });

    await sql.begin(async (tx) => {
      const refundId = id("ref");
      await this.payments.insertRefund(tx, {
        id: refundId,
        orderId: order.id,
        paymentId: payment.id,
        providerRef: providerRefund.providerRef,
        amountVnd,
        reason: input.reason,
        createdBy: actor.id
      });
      for (const line of computed.lines) {
        await this.repo.applyRefundLine(tx, line.orderItemId, line.refundQty);
      }
      await this.repo.addRefundedAmount(tx, order.id, amountVnd);

      const fullyRefunded = order.refunded_vnd + amountVnd >= order.total_vnd;
      const nextStatus: OrderStatus = fullyRefunded ? "refunded" : "partially_refunded";
      if (order.status !== nextStatus) {
        assertTransition(order.status, nextStatus);
        await this.repo.setStatus(tx, order.id, nextStatus);
      }

      if (input.restock) {
        await this.repo.restockOrder(tx, order.id);
      }

      await this.orders.appendEvent(tx, {
        orderId: order.id,
        type: "refunded",
        fromStatus: order.status,
        toStatus: nextStatus,
        actorType: "staff",
        actorId: actor.id,
        payload: { amountVnd, reason: input.reason, restock: input.restock }
      });

      await this.audit.log(
        {
          actor,
          action: "order.refund",
          entityType: "order",
          entityId: order.id,
          before: { refundedVnd: order.refunded_vnd, status: order.status },
          after: { refundedVnd: order.refunded_vnd + amountVnd, amountVnd, reason: input.reason },
          request
        },
        tx
      );
    });

    await this.queue.enqueue("send-refund", { orderId: order.id, amountVnd });
    return this.detail(number);
  }

  async cancel(number: string, actor: AuthUser, request: Request) {
    const order = await this.orders.findByNumber(number);
    if (!order) throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);

    await sql.begin(async (tx) => {
      assertTransition(order.status, "cancelled");
      await this.repo.setStatus(tx, order.id, "cancelled");
      await this.repo.restockOrder(tx, order.id);
      await this.orders.appendEvent(tx, {
        orderId: order.id,
        type: "cancelled",
        fromStatus: order.status,
        toStatus: "cancelled",
        actorType: "staff",
        actorId: actor.id
      });
      await this.audit.log(
        { actor, action: "order.cancel", entityType: "order", entityId: order.id, request },
        tx
      );
    });
    return this.detail(number);
  }

  async addNote(number: string, body: unknown, actor: AuthUser) {
    const input = orderNoteSchema.parse(body);
    const order = await this.orders.findByNumber(number);
    if (!order) throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);
    await this.repo.insertNote({
      id: id("nte"),
      orderId: order.id,
      authorId: actor.id,
      authorEmail: actor.email,
      body: input.body,
      isInternal: input.isInternal
    });
    return this.detail(number);
  }
}

function trackingUrl(carrier: string, code: string): string {
  if (carrier === "ghn") return `https://donhang.ghn.vn/?order_code=${code}`;
  if (carrier === "vtp") return `https://viettelpost.com.vn/tra-cuu?code=${code}`;
  return "";
}
