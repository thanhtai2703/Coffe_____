import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  computePricing,
  nextBillingDate,
  nextRetryAt,
  subscriptionUnitPrice,
  type PricingItem
} from "@rangxay/contracts";
import { sqlClient as sql } from "../../db/client.js";
import { Clock } from "../../lib/clock.js";
import { id } from "../../lib/id.js";
import { JobQueue } from "../../lib/job-queue.js";
import { InventoryRepository } from "../inventory/inventory.repository.js";
import { OrderRepository } from "../order/order.repository.js";
import { PaymentRepository } from "../payment/payment.repository.js";
import { PaymentProvider } from "../payment/payment-provider.js";
import { SubscriptionRepository, type SubscriptionRow } from "./subscription.repository.js";

const RESERVATION_TTL_MS = 15 * 60 * 1000;
const OUT_OF_STOCK_DEFER_MS = 24 * 60 * 60 * 1000;
const MAX_DUNNING_ATTEMPTS = 3; // 3 retries (3/5/7 days), then cancel on the 4th

export type CycleOutcome =
  | { result: "skipped_duplicate" }
  | { result: "deferred_out_of_stock" }
  | { result: "paused_inactive_variant" }
  | { result: "succeeded"; orderId: string; orderNumber: string }
  | { result: "failed"; failureCode: string }
  | { result: "cancelled_dunning" };

/**
 * Processes exactly one billing cycle for a subscription. Reuses the Phase 3
 * order primitives (reserve → price → insert) rather than the cart flow.
 *
 * Idempotency has two layers: the BullMQ-style jobId in the worker, and the
 * UNIQUE(subscription_id, cycle_number) claim here — a second concurrent run
 * claims nothing and exits.
 */
@Injectable()
export class SubscriptionCycleService {
  constructor(
    private readonly subs: SubscriptionRepository,
    private readonly orders: OrderRepository,
    private readonly inventory: InventoryRepository,
    private readonly payments: PaymentRepository,
    private readonly provider: PaymentProvider,
    private readonly queue: JobQueue,
    private readonly clock: Clock
  ) {}

  async processCycle(subscriptionId: string, cycleNumber: number): Promise<CycleOutcome> {
    const sub = await this.subs.findById(subscriptionId);
    if (!sub || (sub.status !== "active" && sub.status !== "past_due")) {
      return { result: "skipped_duplicate" };
    }

    // Layer 2 idempotency: claim the cycle. Loser exits.
    const claimed = await this.subs.claimCycle(sql, {
      id: id("cyc"),
      subscriptionId: sub.id,
      cycleNumber,
      scheduledAt: sub.next_billing_at
    });
    if (!claimed) return { result: "skipped_duplicate" };

    const items = await this.subs.items(sub.id);
    if (items.length === 0) {
      await this.subs.failCycle(sql, sub.id, cycleNumber, "no_items");
      return { result: "failed", failureCode: "no_items" };
    }

    // Load current variant pricing/context.
    const variantIds = [...new Set(items.map((i) => i.variant_id))];
    const ctx = await this.orders.loadVariantPricingContext(variantIds);

    // Step 3: variant no longer active → pause + email (no silent drop).
    const inactive = items.find((item) => !ctx.get(item.variant_id)?.active);
    if (inactive) {
      await this.subs.failCycle(sql, sub.id, cycleNumber, "variant_inactive");
      await this.subs.setStatus(sql, sub.id, "paused", { pausedUntil: null });
      await this.subs.appendEvent(sql, {
        subscriptionId: sub.id,
        type: "paused_inactive_variant",
        actorType: "system",
        payload: { variantId: inactive.variant_id }
      });
      await this.queue.enqueue("send-order-confirmation", { subscriptionId: sub.id, type: "sub_paused" });
      return { result: "paused_inactive_variant" };
    }

    // Step 2: stock check. Not enough → defer 24h, don't charge (shop's fault).
    for (const item of items) {
      const available = await this.inventory.availableForVariant(item.variant_id);
      if (available < item.quantity) {
        const deferTo = new Date(this.clock.now().getTime() + OUT_OF_STOCK_DEFER_MS);
        await this.subs.failCycle(sql, sub.id, cycleNumber, "out_of_stock");
        // Re-open the cycle number by leaving the subscription due later.
        await sql.unsafe(`DELETE FROM subscription_cycles WHERE subscription_id = $1 AND cycle_number = $2`, [sub.id, cycleNumber]);
        await this.subs.setNextBilling(sql, sub.id, deferTo);
        await this.subs.appendEvent(sql, {
          subscriptionId: sub.id,
          type: "deferred_out_of_stock",
          actorType: "system",
          payload: { variantId: item.variant_id, deferTo: deferTo.toISOString() }
        });
        await this.queue.enqueue("send-order-confirmation", { subscriptionId: sub.id, type: "sub_delayed" });
        return { result: "deferred_out_of_stock" };
      }
    }

    // Build pricing with the subscription discount applied to unit prices.
    const pricingItems: PricingItem[] = items.map((item) => {
      const current = ctx.get(item.variant_id)!;
      return {
        variantId: item.variant_id,
        productId: current.productId,
        collectionIds: current.collectionIds,
        quantity: item.quantity,
        unitPriceVnd: subscriptionUnitPrice(current.priceVnd, sub.discount_percent)
      };
    });
    const pricing = computePricing({ items: pricingItems, coupon: null, now: this.clock.now() });

    // Create the order (reserve inside the tx), reusing Phase 3 primitives.
    const orderId = id("ord");
    const reserveExpiresAt = new Date(this.clock.now().getTime() + RESERVATION_TTL_MS);
    const discountByVariant = new Map(pricing.lines.map((line) => [line.variantId, line]));

    let orderNumber = "";
    await sql.begin(async (tx) => {
      const sortedForReserve = [...items].sort((a, b) => a.variant_id.localeCompare(b.variant_id));
      const batchByVariant = new Map<string, { batchId: string; roastDate: string }>();
      for (const item of sortedForReserve) {
        const reservations = await this.inventory.reserve(tx, {
          variantId: item.variant_id,
          quantity: item.quantity,
          orderId,
          expiresAt: reserveExpiresAt
        });
        const first = reservations[0];
        if (first) batchByVariant.set(item.variant_id, { batchId: first.batchId, roastDate: first.roastDate });
      }

      orderNumber = await this.orders.nextOrderNumber(tx);
      await this.orders.insertOrder(tx, {
        id: orderId,
        number: orderNumber,
        userId: sub.user_id,
        cartId: null,
        email: sub.email,
        phone: sub.ship_phone,
        lookupToken: randomBytes(16).toString("base64url"),
        shipRecipient: sub.ship_recipient,
        shipPhone: sub.ship_phone,
        shipLine1: sub.ship_line1,
        shipWard: sub.ship_ward,
        shipDistrict: sub.ship_district,
        shipProvince: sub.ship_province,
        shipNote: `Subscription ${sub.id} cycle ${cycleNumber}`,
        subtotalVnd: pricing.subtotalVnd,
        discountVnd: pricing.discountVnd,
        shippingVnd: pricing.shippingVnd,
        totalVnd: pricing.totalVnd,
        couponCode: null,
        reserveExpiresAt
      });

      for (const item of items) {
        const current = ctx.get(item.variant_id)!;
        const line = discountByVariant.get(item.variant_id)!;
        const batch = batchByVariant.get(item.variant_id) ?? null;
        await this.orders.insertOrderItem(tx, {
          id: id("oit"),
          orderId,
          variantId: item.variant_id,
          sku: current.variantLabel,
          productName: current.productName,
          variantLabel: current.variantLabel,
          imageUrl: current.imageUrl,
          unitPriceVnd: subscriptionUnitPrice(current.priceVnd, sub.discount_percent),
          quantity: item.quantity,
          lineSubtotalVnd: line.subtotalVnd,
          lineDiscountVnd: line.discountVnd,
          lineTotalVnd: line.totalVnd,
          batchId: batch?.batchId ?? null,
          roastDate: batch?.roastDate ?? null
        });
      }

      await this.orders.appendEvent(tx, {
        orderId,
        type: "created",
        toStatus: "awaiting_payment",
        actorType: "system",
        payload: { subscriptionId: sub.id, cycleNumber }
      });

      // Payment record for the off-session charge.
      await this.payments.createPayment({
        id: id("pay"),
        orderId,
        provider: this.provider.name,
        providerRef: `sub_${sub.id}_cycle_${cycleNumber}`,
        amountVnd: pricing.totalVnd
      });
    });

    // Step 5: off-session charge (outside the tx). Idempotency key = sub+cycle.
    const charge = this.provider.chargeOffSession({
      paymentMethodRef: sub.payment_method_ref ?? "pm_default",
      amountVnd: pricing.totalVnd,
      idempotencyKey: `sub_${sub.id}_cycle_${cycleNumber}`
    });

    if (charge.ok) {
      return this.onCycleSuccess(sub, cycleNumber, orderId, orderNumber, charge.providerRef);
    }
    return this.onCycleFailure(sub, cycleNumber, orderId, charge.failureCode, charge.failureMessage);
  }

  private async onCycleSuccess(
    sub: SubscriptionRow,
    cycleNumber: number,
    orderId: string,
    orderNumber: string,
    providerRef: string
  ): Promise<CycleOutcome> {
    const nextBillingAt = nextBillingDate(sub.next_billing_at, sub.interval_unit, sub.interval_count, sub.anchor_day);
    await sql.begin(async (tx) => {
      await this.payments.setOrderStatus(tx, orderId, "paid", { placed: true });
      await this.inventory.commitForOrder(tx, orderId);
      await this.payments.markPaymentSucceeded(tx, { orderId, providerRef, method: "card" });
      await this.orders.appendEvent(tx, {
        orderId,
        type: "paid",
        fromStatus: "awaiting_payment",
        toStatus: "paid",
        actorType: "system",
        payload: { subscriptionId: sub.id }
      });
      await this.subs.completeCycle(tx, sub.id, cycleNumber, orderId);
      await this.subs.advanceCycle(tx, sub.id, cycleNumber, nextBillingAt);
      await this.subs.appendEvent(tx, {
        subscriptionId: sub.id,
        type: "cycle_billed",
        actorType: "system",
        payload: { cycleNumber, orderNumber }
      });
    });
    await this.queue.enqueue("send-order-confirmation", { orderId, subscriptionId: sub.id, type: "sub_cycle" });
    return { result: "succeeded", orderId, orderNumber };
  }

  private async onCycleFailure(
    sub: SubscriptionRow,
    cycleNumber: number,
    orderId: string,
    failureCode: string,
    failureMessage: string
  ): Promise<CycleOutcome> {
    const now = this.clock.now();
    const attempts = sub.failed_attempts + 1;

    await sql.begin(async (tx) => {
      // Release the order's reservations and mark it failed.
      await this.inventory.releaseForOrder(tx, orderId);
      await this.payments.setOrderStatus(tx, orderId, "payment_failed");
      await this.payments.markPaymentFailed(tx, { orderId, failureCode, failureMessage });
      await this.orders.appendEvent(tx, {
        orderId,
        type: "payment_failed",
        fromStatus: "awaiting_payment",
        toStatus: "payment_failed",
        actorType: "system",
        payload: { subscriptionId: sub.id, failureCode }
      });
      await this.subs.failCycle(tx, sub.id, cycleNumber, failureCode);
    });

    const retryAt = nextRetryAt(attempts, now);
    if (retryAt === null || attempts > MAX_DUNNING_ATTEMPTS) {
      // Dunning exhausted → cancel.
      await this.subs.setStatus(sql, sub.id, "cancelled", { cancelledAt: now, cancelReason: "dunning_exhausted" });
      await this.subs.appendEvent(sql, {
        subscriptionId: sub.id,
        type: "cancelled_dunning",
        actorType: "system",
        payload: { attempts }
      });
      await this.queue.enqueue("send-payment-failed", { subscriptionId: sub.id, type: "subscription_cancelled" });
      return { result: "cancelled_dunning" };
    }

    await this.subs.recordFailure(sql, sub.id, retryAt, attempts, now);
    await this.subs.appendEvent(sql, {
      subscriptionId: sub.id,
      type: "payment_failed",
      actorType: "system",
      payload: { attempts, failureCode, retryAt: retryAt.toISOString() }
    });
    await this.queue.enqueue("send-payment-failed", { subscriptionId: sub.id, type: "dunning", failureCode });
    return { result: "failed", failureCode };
  }
}
