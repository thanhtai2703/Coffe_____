import { describe, expect, it } from "vitest";
import { applyCartQuantityLocally, mergeCarts, type CartItemSnapshot, type VariantCartState } from "./cart.js";

const state = new Map<string, VariantCartState>([
  ["a", { exists: true, active: true, available: 10, priceVnd: 100 }],
  ["b", { exists: true, active: true, available: 4, priceVnd: 200 }],
  ["c", { exists: true, active: true, available: 0, priceVnd: 300 }],
  ["d", { exists: true, active: false, available: 8, priceVnd: 400 }],
  ["e", { exists: true, active: true, available: 120, priceVnd: 500 }],
  ["f", { exists: true, active: true, available: 3, priceVnd: 650 }]
]);

function item(variantId: string, quantity: number, snapshotPriceVnd = state.get(variantId)?.priceVnd ?? 999) {
  return {
    id: `itm_${variantId}_${quantity}`,
    variantId,
    quantity,
    snapshotPriceVnd,
    productName: `Product ${variantId}`,
    variantLabel: `Variant ${variantId}`,
    addedAt: `2026-07-24T00:00:0${quantity}.000Z`
  } satisfies CartItemSnapshot;
}

describe("mergeCarts", () => {
  it("keeps user cart when guest cart is empty", () => {
    const result = mergeCarts({ guestItems: [], userItems: [item("a", 2), item("b", 1)], variantState: state });
    expect(result.items.map((line) => line.variantId)).toEqual(["b", "a"]);
  });

  it("uses guest cart when user cart is empty", () => {
    const result = mergeCarts({ guestItems: [item("a", 2), item("b", 1)], userItems: [], variantState: state });
    expect(result.items).toHaveLength(2);
  });

  it("returns an empty cart when both carts are empty", () => {
    expect(mergeCarts({ guestItems: [], userItems: [], variantState: state }).items).toEqual([]);
  });

  it("uses MAX quantity for duplicate variants when user quantity is larger", () => {
    const result = mergeCarts({ guestItems: [item("a", 2)], userItems: [item("a", 3)], variantState: state });
    expect(result.items).toMatchObject([{ variantId: "a", quantity: 3 }]);
  });

  it("uses MAX quantity for duplicate variants when guest quantity is larger", () => {
    const result = mergeCarts({ guestItems: [item("a", 5)], userItems: [item("a", 1)], variantState: state });
    expect(result.items).toMatchObject([{ variantId: "a", quantity: 5 }]);
  });

  it("removes archived variants", () => {
    const result = mergeCarts({ guestItems: [item("d", 1)], userItems: [], variantState: state });
    expect(result.items).toEqual([]);
    expect(result.removed).toEqual([{ variantId: "d", label: "Variant d", reason: "archived" }]);
  });

  it("keeps unavailable variants with quantity intact", () => {
    const result = mergeCarts({ guestItems: [item("c", 2)], userItems: [], variantState: state });
    expect(result.items).toMatchObject([{ variantId: "c", quantity: 2 }]);
    expect(result.adjusted).toEqual([]);
  });

  it("adjusts quantity down to available stock", () => {
    const result = mergeCarts({ guestItems: [item("b", 5)], userItems: [], variantState: state });
    expect(result.items).toMatchObject([{ variantId: "b", quantity: 4 }]);
    expect(result.adjusted).toEqual([{ variantId: "b", label: "Variant b", from: 5, to: 4 }]);
  });

  it("reports price changes", () => {
    const result = mergeCarts({ guestItems: [item("a", 1, 90)], userItems: [], variantState: state });
    expect(result.priceChanges).toEqual([{ variantId: "a", label: "Variant a", from: 90, to: 100 }]);
  });

  it("reports both price changes and quantity adjustments", () => {
    const result = mergeCarts({ guestItems: [item("f", 5, 600)], userItems: [], variantState: state });
    expect(result.items).toMatchObject([{ variantId: "f", quantity: 3 }]);
    expect(result.adjusted).toEqual([{ variantId: "f", label: "Variant f", from: 5, to: 3 }]);
    expect(result.priceChanges).toEqual([{ variantId: "f", label: "Variant f", from: 600, to: 650 }]);
  });

  it("merges three guest items and three user items with one duplicate into five items", () => {
    const result = mergeCarts({
      guestItems: [item("a", 2), item("b", 2), item("c", 1)],
      userItems: [item("a", 1), item("e", 1), item("f", 1)],
      variantState: state
    });
    expect(result.items.map((line) => line.variantId).sort()).toEqual(["a", "b", "c", "e", "f"]);
  });

  it("caps merged quantity at 99", () => {
    const result = mergeCarts({ guestItems: [item("e", 120)], userItems: [], variantState: state });
    expect(result.items).toMatchObject([{ variantId: "e", quantity: 99 }]);
    expect(result.adjusted).toEqual([{ variantId: "e", label: "Variant e", from: 120, to: 99 }]);
  });

  it("removes variants missing from the state map", () => {
    const result = mergeCarts({ guestItems: [item("missing", 1)], userItems: [], variantState: state });
    expect(result.items).toEqual([]);
    expect(result.removed).toEqual([{ variantId: "missing", label: "Variant missing", reason: "archived" }]);
  });

  it("returns all removed entries when every item is gone", () => {
    const result = mergeCarts({
      guestItems: [item("missing", 1), item("d", 1)],
      userItems: [item("missing_2", 1)],
      variantState: state
    });
    expect(result.items).toEqual([]);
    expect(result.removed).toHaveLength(3);
  });

  it("is idempotent for the same input", () => {
    const input = { guestItems: [item("a", 2), item("b", 5)], userItems: [item("a", 3)], variantState: state };
    expect(mergeCarts(input)).toEqual(mergeCarts(input));
  });
});

describe("applyCartQuantityLocally", () => {
  it("updates subtotal and item count without waiting for the server", () => {
    const cart = {
      id: "crt_1",
      status: "active",
      currency: "VND",
      expiresAt: "2026-08-24T00:00:00.000Z",
      itemCount: 1,
      subtotalVnd: 100,
      items: [
        {
          id: "ci_1",
          variantId: "a",
          quantity: 1,
          unitPriceVnd: 100,
          snapshotPriceVnd: 100,
          priceChanged: false,
          availability: "ok",
          maxQuantity: 10,
          productName: "A",
          variantLabel: "250g"
        }
      ]
    } as const;

    expect(applyCartQuantityLocally(cart, "ci_1", 3)).toMatchObject({
      itemCount: 3,
      subtotalVnd: 300,
      items: [{ quantity: 3 }]
    });
  });
});
