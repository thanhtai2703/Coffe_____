import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import {
  addCartItemSchema,
  ErrorCode,
  mergeCarts,
  updateCartItemSchema,
  type AddCartItemInput,
  type AuthUser,
  type UpdateCartItemInput
} from "@rangxay/contracts";
import { ulid } from "ulid";
import { verifyAccessToken } from "../../lib/access-token.js";
import { DomainError } from "../../lib/domain-error.js";
import { clearCookie, parseCookies, setHttpOnlyCookie } from "../../lib/http.js";
import { env } from "../../config/env.js";
import { CartRepository, type CartRow } from "./cart.repository.js";

const CART_COOKIE = "cart_token";
const GUEST_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const USER_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

@Injectable()
export class CartService {
  constructor(private readonly carts: CartRepository) {}

  async getCart(request: Request, response: Response) {
    const cart = await this.resolveCart(request, response);
    return this.carts.getCartResponse(cart);
  }

  async addItem(body: unknown, request: Request, response: Response) {
    const input = addCartItemSchema.parse(body) satisfies AddCartItemInput;
    const cart = await this.resolveCart(request, response);
    const snapshot = await this.carts.getVariantSnapshot(input.variantId);
    if (!snapshot?.active) {
      throw new DomainError(ErrorCode.NOT_FOUND, "Variant is not available", { variantId: input.variantId }, 404);
    }
    if (snapshot.available <= 0 || input.quantity > snapshot.available) {
      throw new DomainError(
        ErrorCode.INSUFFICIENT_STOCK,
        "Not enough stock for this variant",
        { variantId: input.variantId, available: snapshot.available, requested: input.quantity },
        409
      );
    }

    await this.carts.addItem({
      cartId: cart.id,
      itemId: id("cit"),
      variantId: input.variantId,
      quantity: input.quantity,
      snapshot
    });
    return this.carts.getCartResponse(cart);
  }

  async updateItem(itemId: string, body: unknown, request: Request, response: Response) {
    const input = updateCartItemSchema.parse(body) satisfies UpdateCartItemInput;
    const cart = await this.resolveCart(request, response);

    if (input.quantity > 0) {
      const item = await this.carts.findCartItem(cart.id, itemId);
      if (!item) throw new DomainError(ErrorCode.NOT_FOUND, "Cart item not found", { itemId }, 404);
      if (!item.active || item.available <= 0 || input.quantity > item.available) {
        throw new DomainError(
          ErrorCode.INSUFFICIENT_STOCK,
          "Not enough stock for this variant",
          { variantId: item.variant_id, available: item.available, requested: input.quantity },
          409
        );
      }
    }

    await this.carts.updateItemQuantity({ cartId: cart.id, itemId, quantity: input.quantity });
    return this.carts.getCartResponse(cart);
  }

  async deleteItem(itemId: string, request: Request, response: Response) {
    const cart = await this.resolveCart(request, response);
    await this.carts.deleteItem(cart.id, itemId);
    return this.carts.getCartResponse(cart);
  }

  async clear(request: Request, response: Response) {
    const cart = await this.resolveCart(request, response);
    await this.carts.clearCart(cart.id);
    return this.carts.getCartResponse(cart);
  }

  async merge(request: Request, response: Response) {
    const user = this.optionalUser(request);
    if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);

    const guestToken = parseCookies(request.headers.cookie).cart_token;
    const guestCart = guestToken ? await this.carts.findActiveCartByGuestToken(guestToken) : undefined;
    const existingUserCart = await this.carts.findActiveCartByUserId(user.id);

    if (!guestCart) {
      const cart = existingUserCart ?? (await this.createUserCart(user.id));
      return { cart: await this.carts.getCartResponse(cart), removed: [], adjusted: [], priceChanges: [] };
    }

    const guestItems = await this.carts.getSnapshots(guestCart.id);
    if (!existingUserCart) {
      const cart = await this.carts.attachGuestCartToUser({
        cartId: guestCart.id,
        userId: user.id,
        expiresAt: userExpiry()
      });
      clearCookie(response, CART_COOKIE, env.COOKIE_SECURE);
      return {
        cart: await this.carts.getCartResponse(cart ?? guestCart),
        removed: [],
        adjusted: [],
        priceChanges: []
      };
    }

    if (guestItems.length === 0) {
      clearCookie(response, CART_COOKIE, env.COOKIE_SECURE);
      return { cart: await this.carts.getCartResponse(existingUserCart), removed: [], adjusted: [], priceChanges: [] };
    }

    const userItems = await this.carts.getSnapshots(existingUserCart.id);
    const variantIds = [...new Set([...guestItems, ...userItems].map((item) => item.variantId))];
    const variantState = await this.carts.getVariantStates(variantIds);
    const result = mergeCarts({ guestItems, userItems, variantState });

    await this.carts.mergeIntoUserCart({
      guestCartId: guestCart.id,
      userCartId: existingUserCart.id,
      items: result.items
    });
    clearCookie(response, CART_COOKIE, env.COOKIE_SECURE);

    return {
      cart: await this.carts.getCartResponse(existingUserCart),
      removed: result.removed,
      adjusted: result.adjusted,
      priceChanges: result.priceChanges
    };
  }

  private async resolveCart(request: Request, response: Response): Promise<CartRow> {
    const user = this.optionalUser(request);
    if (user) return (await this.carts.findActiveCartByUserId(user.id)) ?? (await this.createUserCart(user.id));

    const cookies = parseCookies(request.headers.cookie);
    const existing = cookies.cart_token ? await this.carts.findActiveCartByGuestToken(cookies.cart_token) : undefined;
    if (existing) return existing;

    const guestToken = randomBytes(32).toString("base64url");
    const cart = await this.carts.createGuestCart({
      id: id("crt"),
      guestToken,
      expiresAt: guestExpiry()
    });
    setHttpOnlyCookie(response, CART_COOKIE, guestToken, {
      maxAgeSeconds: GUEST_MAX_AGE_SECONDS,
      secure: env.COOKIE_SECURE
    });
    if (!cart) throw new DomainError(ErrorCode.CONFLICT, "Could not create cart", undefined, 409);
    return cart;
  }

  private optionalUser(request: Request): AuthUser | undefined {
    const header = request.headers.authorization;
    const token = typeof header === "string" && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    return token ? verifyAccessToken(token) : undefined;
  }

  private async createUserCart(userId: string) {
    const cart = await this.carts.createUserCart({ id: id("crt"), userId, expiresAt: userExpiry() });
    if (!cart) throw new DomainError(ErrorCode.CONFLICT, "Could not create cart", undefined, 409);
    return cart;
  }
}

function id(prefix: string) {
  return `${prefix}_${ulid().toLowerCase()}`;
}

function guestExpiry() {
  return new Date(Date.now() + GUEST_MAX_AGE_SECONDS * 1000);
}

function userExpiry() {
  return new Date(Date.now() + USER_MAX_AGE_SECONDS * 1000);
}
