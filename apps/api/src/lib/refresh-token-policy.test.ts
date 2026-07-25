import { describe, expect, it } from "vitest";
import { classifyRefreshToken } from "./refresh-token-policy.js";

describe("classifyRefreshToken", () => {
  const now = new Date("2026-07-24T00:00:00.000Z");

  it("rejects missing tokens", () => {
    expect(classifyRefreshToken(undefined, now)).toBe("missing");
  });

  it("rejects revoked tokens", () => {
    expect(classifyRefreshToken({ expiresAt: new Date("2026-07-25"), revokedAt: now }, now)).toBe("invalid");
  });

  it("detects refresh token reuse", () => {
    expect(classifyRefreshToken({ expiresAt: new Date("2026-07-25"), usedAt: now }, now)).toBe("reuse");
  });

  it("allows fresh valid tokens to rotate", () => {
    expect(classifyRefreshToken({ expiresAt: new Date("2026-07-25") }, now)).toBe("rotate");
  });
});
