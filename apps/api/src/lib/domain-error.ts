import type { ErrorCode } from "@rangxay/contracts";

export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
    public readonly status = 422
  ) {
    super(message);
  }
}
