export type RefreshTokenPolicyInput =
  | {
      expiresAt: Date;
      revokedAt?: Date | null | undefined;
      usedAt?: Date | null | undefined;
    }
  | undefined;

export type RefreshTokenDecision = "missing" | "invalid" | "reuse" | "rotate";

export function classifyRefreshToken(input: RefreshTokenPolicyInput, now = new Date()): RefreshTokenDecision {
  if (!input) return "missing";
  if (input.revokedAt || input.expiresAt < now) return "invalid";
  if (input.usedAt) return "reuse";
  return "rotate";
}
