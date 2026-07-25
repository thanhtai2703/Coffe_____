export const ErrorCode = {
  VALIDATION_FAILED: "VALIDATION_FAILED",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",
  INSUFFICIENT_STOCK: "INSUFFICIENT_STOCK",
  RESERVATION_EXPIRED: "RESERVATION_EXPIRED",
  INVALID_STATE_TRANSITION: "INVALID_STATE_TRANSITION",
  COUPON_INVALID: "COUPON_INVALID",
  PAYMENT_FAILED: "PAYMENT_FAILED"
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export type ErrorEnvelope = {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown | undefined;
    requestId: string;
  };
};
