import { Injectable } from "@nestjs/common";
import {
  cancelSubscriptionSchema,
  changeItemsSchema,
  createSubscriptionSchema,
  ErrorCode,
  nextBillingDate,
  rescheduleSchema,
  type AuthUser,
  type SubscriptionResponse
} from "@rangxay/contracts";
import type { Request } from "express";
import { sqlClient as sql } from "../../db/client.js";
import { verifyAccessToken } from "../../lib/access-token.js";
import { Clock } from "../../lib/clock.js";
import { DomainError } from "../../lib/domain-error.js";
import { id } from "../../lib/id.js";
import { SubscriptionCycleService } from "./subscription-cycle.service.js";
import { SubscriptionRepository, type SubscriptionRow } from "./subscription.repository.js";

const MAX_RESCHEDULE_DAYS = 14;

@Injectable()
export class SubscriptionService {
  constructor(
    private readonly subs: SubscriptionRepository,
    private readonly cycles: SubscriptionCycleService,
    private readonly clock: Clock
  ) {}

  async create(body: unknown, request: Request): Promise<SubscriptionResponse> {
    const user = this.requireUser(request);
    const input = createSubscriptionSchema.parse(body);

    const now = this.clock.now();
    // First cycle bills now; next_billing is one interval out.
    const subscriptionId = id("sub");
    await sql.begin(async (tx) => {
      await this.subs.insert(tx, {
        id: subscriptionId,
        user_id: user.id,
        status: "active",
        interval_unit: input.intervalUnit,
        interval_count: input.intervalCount,
        anchor_day: input.anchorDay ?? null,
        next_billing_at: now,
        current_cycle: 0,
        ship_recipient: input.shipping.recipient,
        ship_phone: input.shipping.phone,
        ship_line1: input.shipping.line1,
        ship_ward: input.shipping.ward,
        ship_district: input.shipping.district,
        ship_province: input.shipping.province,
        email: input.email,
        payment_method_ref: "pm_default",
        discount_percent: 5,
        failed_attempts: 0,
        paused_until: null,
        startedAt: now
      });
      for (const item of input.items) {
        await this.subs.insertItem(tx, { id: id("sbi"), subscriptionId, variantId: item.variantId, quantity: item.quantity });
      }
      await this.subs.appendEvent(tx, { subscriptionId, type: "created", actorType: "customer" });
    });

    // Bill the first cycle immediately (reuses the cycle processor).
    await this.cycles.processCycle(subscriptionId, 1);

    const row = await this.subs.findById(subscriptionId);
    return this.subs.toResponse(row!);
  }

  async listMine(request: Request): Promise<{ items: SubscriptionResponse[] }> {
    const user = this.requireUser(request);
    const rows = await this.subs.listByUser(user.id);
    const items = await Promise.all(rows.map((row) => this.subs.toResponse(row)));
    return { items };
  }

  async detail(subscriptionId: string, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    return this.subs.toResponse(sub);
  }

  async skipNext(subscriptionId: string, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    if (sub.status !== "active") throw new DomainError(ErrorCode.SUBSCRIPTION_INVALID, "Only active subscriptions can skip", undefined, 409);

    const nextBillingAt = nextBillingDate(sub.next_billing_at, sub.interval_unit, sub.interval_count, sub.anchor_day);
    await sql.begin(async (tx) => {
      await this.subs.skipCycle(tx, {
        id: id("cyc"),
        subscriptionId: sub.id,
        cycleNumber: sub.current_cycle + 1,
        scheduledAt: sub.next_billing_at
      });
      await this.subs.advanceCycle(tx, sub.id, sub.current_cycle + 1, nextBillingAt);
      await this.subs.appendEvent(tx, { subscriptionId: sub.id, type: "skipped", actorType: "customer" });
    });
    return this.detail(subscriptionId, request);
  }

  async pause(subscriptionId: string, request: Request, days = 30): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    const pausedUntil = new Date(this.clock.now().getTime() + days * 24 * 60 * 60 * 1000);
    await this.subs.setStatus(sql, sub.id, "paused", { pausedUntil });
    await this.subs.appendEvent(sql, { subscriptionId: sub.id, type: "paused", actorType: "customer", payload: { pausedUntil: pausedUntil.toISOString() } });
    return this.detail(subscriptionId, request);
  }

  async resume(subscriptionId: string, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    await this.subs.setStatus(sql, sub.id, "active", { pausedUntil: null });
    await this.subs.appendEvent(sql, { subscriptionId: sub.id, type: "resumed", actorType: "customer" });
    return this.detail(subscriptionId, request);
  }

  async changeItems(subscriptionId: string, body: unknown, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    const input = changeItemsSchema.parse(body);
    await sql.begin(async (tx) => {
      await this.subs.replaceItems(
        tx,
        sub.id,
        input.items.map((item) => ({ id: id("sbi"), variantId: item.variantId, quantity: item.quantity }))
      );
      await this.subs.appendEvent(tx, { subscriptionId: sub.id, type: "items_changed", actorType: "customer" });
    });
    return this.detail(subscriptionId, request);
  }

  async reschedule(subscriptionId: string, body: unknown, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    const input = rescheduleSchema.parse(body);
    const target = new Date(input.nextBillingAt);
    const now = this.clock.now();

    if (Number.isNaN(target.getTime()) || target.getTime() < now.getTime()) {
      throw new DomainError(ErrorCode.SUBSCRIPTION_INVALID, "Cannot reschedule into the past", undefined, 422);
    }
    const maxShift = sub.next_billing_at.getTime() + MAX_RESCHEDULE_DAYS * 24 * 60 * 60 * 1000;
    if (target.getTime() > maxShift) {
      throw new DomainError(ErrorCode.SUBSCRIPTION_INVALID, `Can shift at most ${MAX_RESCHEDULE_DAYS} days`, undefined, 422);
    }

    await this.subs.setNextBilling(sql, sub.id, target);
    await this.subs.appendEvent(sql, { subscriptionId: sub.id, type: "rescheduled", actorType: "customer", payload: { nextBillingAt: target.toISOString() } });
    return this.detail(subscriptionId, request);
  }

  async cancel(subscriptionId: string, body: unknown, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    const input = cancelSubscriptionSchema.parse(body ?? {});
    await this.subs.setStatus(sql, sub.id, "cancelled", { cancelledAt: this.clock.now(), cancelReason: input.reason ?? "customer_request" });
    await this.subs.appendEvent(sql, { subscriptionId: sub.id, type: "cancelled", actorType: "customer", payload: { reason: input.reason } });
    return this.detail(subscriptionId, request);
  }

  /** Customer updated their card → retry immediately, don't wait for the schedule. */
  async updatePaymentMethod(subscriptionId: string, body: { paymentMethodRef?: string }, request: Request): Promise<SubscriptionResponse> {
    const sub = await this.ownedSub(subscriptionId, request);
    const ref = body?.paymentMethodRef ?? "pm_default";
    await this.subs.setPaymentMethod(sub.id, ref);
    await this.subs.appendEvent(sql, { subscriptionId: sub.id, type: "payment_method_updated", actorType: "customer" });

    if (sub.status === "past_due") {
      await this.cycles.processCycle(sub.id, sub.current_cycle + 1);
    }
    return this.detail(subscriptionId, request);
  }

  private async ownedSub(subscriptionId: string, request: Request): Promise<SubscriptionRow> {
    const user = this.requireUser(request);
    const sub = await this.subs.findById(subscriptionId);
    if (!sub || sub.user_id !== user.id) {
      throw new DomainError(ErrorCode.NOT_FOUND, "Subscription not found", { subscriptionId }, 404);
    }
    return sub;
  }

  private requireUser(request: Request): AuthUser {
    const header = request.headers.authorization;
    const token =
      typeof header === "string" && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    const user = token ? verifyAccessToken(token) : undefined;
    if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);
    return user;
  }
}
