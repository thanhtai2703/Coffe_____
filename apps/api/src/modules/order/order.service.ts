import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import {
  computePricing,
  createOrderSchema,
  ErrorCode,
  orderLookupSchema,
  PricingInvariantError,
  type AuthUser,
  type Coupon,
  type CreateOrderInput,
  type CreateOrderResponse,
  type OrderResponse,
  type PricingItem
} from "@rangxay/contracts";
import { verifyAccessToken } from "../../lib/access-token.js";
import { Clock } from "../../lib/clock.js";
import { sqlClient as sql } from "../../db/client.js";
import { DomainError } from "../../lib/domain-error.js";
import { parseCookies } from "../../lib/http.js";
import { id } from "../../lib/id.js";
import { IdempotencyService } from "../../lib/idempotency.js";
import { CartRepository, type CartRow } from "../cart/cart.repository.js";
import { InventoryRepository } from "../inventory/inventory.repository.js";
import { PaymentService } from "../payment/payment.service.js";
import { OrderRepository } from "./order.repository.js";

const RESERVATION_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly carts: CartRepository,
    private readonly inventory: InventoryRepository,
    private readonly payments: PaymentService,
    private readonly idempotency: IdempotencyService,
    private readonly clock: Clock
  ) {}

  async create(
    body: unknown,
    idempotencyKey: string | undefined,
    request: Request,
    _response: Response
  ): Promise<{ code: number; body: CreateOrderResponse }> {
    if (!idempotencyKey) {
      throw new DomainError(ErrorCode.VALIDATION_FAILED, "Idempotency-Key header is required", undefined, 400);
    }
    const input = createOrderSchema.parse(body) satisfies CreateOrderInput;
    const user = this.optionalUser(request);
    const cart = await this.resolveCart(request, user);

    return this.idempotency.run(
      { key: idempotencyKey, endpoint: "POST /v1/orders", userId: user?.id, body: input },
      () => this.createOrderTransaction(input, cart, user)
    );
  }

  private async createOrderTransaction(
    input: CreateOrderInput,
    cart: CartRow,
    user: AuthUser | undefined
  ): Promise<{ code: number; body: CreateOrderResponse }> {
    // 1. Load cart items.
    const cartItems = await this.carts.getSnapshots(cart.id);
    if (cartItems.length === 0) {
      throw new DomainError(ErrorCode.CART_EMPTY, "Cart is empty", undefined, 422);
    }

    // 3. Read CURRENT prices/context (never trust the cart snapshot).
    const variantIds = [...new Set(cartItems.map((item) => item.variantId))];
    const ctx = await this.orders.loadVariantPricingContext(variantIds);

    const priceChanges: Array<{ variantId: string; productName: string; from: number; to: number }> = [];
    for (const item of cartItems) {
      const current = ctx.get(item.variantId);
      if (!current || !current.active) {
        throw new DomainError(
          ErrorCode.NOT_FOUND,
          "A product in your cart is no longer available",
          { variantId: item.variantId },
          409
        );
      }
      if (current.priceVnd !== item.snapshotPriceVnd) {
        priceChanges.push({
          variantId: item.variantId,
          productName: current.productName,
          from: item.snapshotPriceVnd,
          to: current.priceVnd
        });
      }
    }

    // 4. Price changed and not confirmed → abort with the diff.
    if (priceChanges.length > 0 && !input.confirmPrice) {
      throw new DomainError(ErrorCode.PRICE_CHANGED, "Prices changed since you added items", { priceChanges }, 409);
    }

    // Coupon: validated in pure pricing; total usage consumed atomically below.
    let coupon: Coupon | undefined;
    if (input.couponCode) {
      coupon = await this.orders.findCouponByCode(input.couponCode);
      if (!coupon) throw new DomainError(ErrorCode.COUPON_INVALID, "Coupon not found", { code: input.couponCode }, 409);
    }
    const priorRedemptions = coupon
      ? await this.orders.countPriorRedemptions(coupon.id, user?.id ?? null, input.email)
      : 0;

    const pricingItems: PricingItem[] = cartItems.map((item) => {
      const current = ctx.get(item.variantId)!;
      return {
        variantId: item.variantId,
        productId: current.productId,
        collectionIds: current.collectionIds,
        quantity: item.quantity,
        unitPriceVnd: current.priceVnd
      };
    });

    let pricing;
    try {
      pricing = computePricing({
        items: pricingItems,
        coupon: coupon ?? null,
        couponPriorRedemptionsForUser: priorRedemptions,
        now: this.clock.now()
      });
    } catch (err) {
      if (err instanceof PricingInvariantError) {
        throw new DomainError(ErrorCode.PRICING_INVARIANT_VIOLATED, "Money did not reconcile", err.details, 500);
      }
      throw err;
    }

    if (coupon && input.couponCode && !pricing.couponApplied) {
      throw new DomainError(
        ErrorCode.COUPON_INVALID,
        "Coupon is not valid for this order",
        { code: input.couponCode, reason: pricing.couponError },
        409
      );
    }

    const orderId = id("ord");
    const reserveExpiresAt = new Date(this.clock.now().getTime() + RESERVATION_TTL_MS);
    const discountByVariant = new Map(pricing.lines.map((line) => [line.variantId, line]));

    // 2. BEGIN TRANSACTION
    const created = await sql.begin(async (tx) => {
      // 5 + 6. Reserve, variants sorted by variant_id for deadlock safety.
      const sortedForReserve = [...cartItems].sort((a, b) => a.variantId.localeCompare(b.variantId));
      const batchByVariant = new Map<string, { batchId: string; roastDate: string }>();
      for (const item of sortedForReserve) {
        const reservations = await this.inventory.reserve(tx, {
          variantId: item.variantId,
          quantity: item.quantity,
          orderId,
          expiresAt: reserveExpiresAt
        });
        // Record the earliest (FIFO) batch touched, for the item snapshot.
        const first = reservations[0];
        if (first) batchByVariant.set(item.variantId, { batchId: first.batchId, roastDate: first.roastDate });
      }

      // 8. Consume coupon usage atomically.
      if (coupon) {
        const consumed = await this.orders.consumeCouponUsage(tx, coupon.id);
        if (!consumed) {
          throw new DomainError(ErrorCode.COUPON_INVALID, "Coupon usage limit reached", { code: coupon.code }, 409);
        }
      }

      // 9. Insert order + items (full snapshot).
      const number = await this.orders.nextOrderNumber(tx);
      const lookupToken = randomBytes(16).toString("base64url");
      await this.orders.insertOrder(tx, {
        id: orderId,
        number,
        userId: user?.id ?? null,
        cartId: cart.id,
        email: input.email,
        phone: input.phone,
        lookupToken,
        shipRecipient: input.shipping.recipient,
        shipPhone: input.shipping.phone,
        shipLine1: input.shipping.line1,
        shipWard: input.shipping.ward,
        shipDistrict: input.shipping.district,
        shipProvince: input.shipping.province,
        shipNote: input.shipping.note ?? null,
        subtotalVnd: pricing.subtotalVnd,
        discountVnd: pricing.discountVnd,
        shippingVnd: pricing.shippingVnd,
        totalVnd: pricing.totalVnd,
        couponCode: pricing.couponApplied ? (coupon?.code ?? null) : null,
        reserveExpiresAt
      });

      for (const item of cartItems) {
        const current = ctx.get(item.variantId)!;
        const line = discountByVariant.get(item.variantId)!;
        const batch = batchByVariant.get(item.variantId) ?? null;
        await this.orders.insertOrderItem(tx, {
          id: id("oit"),
          orderId,
          variantId: item.variantId,
          sku: current.variantLabel,
          productName: current.productName,
          variantLabel: current.variantLabel,
          imageUrl: current.imageUrl,
          unitPriceVnd: current.priceVnd,
          quantity: item.quantity,
          lineSubtotalVnd: line.subtotalVnd,
          lineDiscountVnd: line.discountVnd,
          lineTotalVnd: line.totalVnd,
          batchId: batch?.batchId ?? null,
          roastDate: batch?.roastDate ?? null
        });
      }

      // 10. Timeline.
      await this.orders.appendEvent(tx, {
        orderId,
        type: "created",
        toStatus: "awaiting_payment",
        actorType: user ? "customer" : "system",
        actorId: user?.id ?? null,
        payload: { number, totalVnd: pricing.totalVnd }
      });

      if (coupon && pricing.couponApplied) {
        await this.orders.insertCouponRedemption(tx, {
          id: id("crd"),
          couponId: coupon.id,
          orderId,
          userId: user?.id ?? null,
          email: input.email,
          amountVnd: pricing.discountVnd
        });
      }

      // 12. Mark cart converted.
      await this.orders.markCartConverted(tx, cart.id);

      return { number };
    });

    // 14. Create payment intent OUTSIDE the transaction (never call the
    //     provider while holding inventory locks).
    const payment = await this.payments.createIntent({
      orderId,
      amountVnd: pricing.totalVnd,
      email: input.email
    });

    const orderRow = await this.orders.findById(orderId);
    if (!orderRow) throw new DomainError(ErrorCode.CONFLICT, "Order vanished after creation", { orderId }, 409);
    const order = await this.orders.toResponse(orderRow, false);

    return {
      code: 201,
      body: {
        order,
        payment: {
          id: payment.id,
          clientSecret: payment.clientSecret,
          amountVnd: payment.amountVnd,
          provider: payment.provider
        }
      }
    };
  }

  async getForRequest(number: string, request: Request): Promise<OrderResponse> {
    const user = this.optionalUser(request);
    const order = await this.orders.findByNumber(number);
    // 404 for not-found OR not-yours, to avoid leaking existence.
    if (!order || (order.user_id && order.user_id !== user?.id)) {
      throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);
    }
    if (!order.user_id && !user) {
      // Guest orders require the lookup endpoint (email + number).
      throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", { number }, 404);
    }
    return this.orders.toResponse(order, true);
  }

  async lookup(body: unknown): Promise<OrderResponse> {
    const input = orderLookupSchema.parse(body);
    const order = await this.orders.findByNumber(input.number);
    if (!order || order.email.toLowerCase() !== input.email.toLowerCase()) {
      throw new DomainError(ErrorCode.NOT_FOUND, "Order not found", undefined, 404);
    }
    return this.orders.toResponse(order, true);
  }

  async listMine(request: Request): Promise<{ items: OrderResponse[] }> {
    const user = this.requireUser(request);
    const rows = await this.orders.listByUser(user.id);
    const items = await Promise.all(rows.map((row) => this.orders.toResponse(row, false)));
    return { items };
  }

  private async resolveCart(request: Request, user: AuthUser | undefined): Promise<CartRow> {
    if (user) {
      const cart = await this.carts.findActiveCartByUserId(user.id);
      if (!cart) throw new DomainError(ErrorCode.CART_EMPTY, "No active cart", undefined, 422);
      return cart;
    }
    const cookies = parseCookies(request.headers.cookie);
    const cart = cookies.cart_token
      ? await this.carts.findActiveCartByGuestToken(cookies.cart_token)
      : undefined;
    if (!cart) throw new DomainError(ErrorCode.CART_EMPTY, "No active cart", undefined, 422);
    return cart;
  }

  private optionalUser(request: Request): AuthUser | undefined {
    const header = request.headers.authorization;
    const token =
      typeof header === "string" && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    return token ? verifyAccessToken(token) : undefined;
  }

  private requireUser(request: Request): AuthUser {
    const user = this.optionalUser(request);
    if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);
    return user;
  }
}
