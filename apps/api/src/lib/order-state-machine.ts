import { ErrorCode, type OrderStatus } from "@rangxay/contracts";
import { DomainError } from "./domain-error.js";

/**
 * The single source of truth for legal order status transitions. Every status
 * change in the codebase must pass through assertTransition — there is no other
 * way to change an order's status.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["awaiting_payment", "cancelled"],
  awaiting_payment: ["paid", "payment_failed", "cancelled", "expired", "needs_attention"],
  payment_failed: ["awaiting_payment", "cancelled"],
  paid: ["processing", "refunded", "partially_refunded"],
  processing: ["shipped", "partially_refunded", "refunded"],
  shipped: ["delivered", "partially_refunded"],
  delivered: ["partially_refunded", "refunded"],
  cancelled: [],
  expired: [],
  refunded: [],
  partially_refunded: ["refunded"],
  needs_attention: ["paid", "cancelled", "refunded"]
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new DomainError(
      ErrorCode.INVALID_STATE_TRANSITION,
      `Cannot move order from ${from} to ${to}`,
      { from, to },
      409
    );
  }
}
