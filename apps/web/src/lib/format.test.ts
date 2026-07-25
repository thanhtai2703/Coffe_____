import { describe, expect, it } from "vitest";
import { formatVnd, statusLabel } from "./format";

describe("format helpers", () => {
  it("formats integer VND without fractional digits", () => {
    expect(formatVnd(350000)).toContain("350.000");
  });

  it("maps stock statuses to storefront labels", () => {
    expect(statusLabel("preorder")).toBe("Pre-order");
    expect(statusLabel("sold_out")).toBe("Het hang");
  });
});
