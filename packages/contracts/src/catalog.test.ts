import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  availableValues,
  decodeCursor,
  encodeCursor,
  parseProductFilters,
  stockStatus
} from "./catalog.js";

describe("parseProductFilters", () => {
  it("defaults unsafe input to a stable public query", () => {
    expect(
      parseProductFilters({
        roast_level: "medium,banana,dark",
        process: "washed,nope",
        sort: "strange",
        price_min: "abc",
        page_size: "999"
      })
    ).toMatchObject({
      roastLevel: [],
      process: [],
      sort: "newest",
      pageSize: 24
    });
  });

  it("keeps filter values shareable through URL params", () => {
    expect(
      parseProductFilters({
        roast_level: "medium,dark",
        process: "honey",
        price_min: "200000",
        price_max: "500000",
        in_stock: "true",
        sort: "price_asc",
        page_size: "12"
      })
    ).toMatchObject({
      roastLevel: ["medium", "dark"],
      process: ["honey"],
      priceMin: 200000,
      priceMax: 500000,
      inStock: true,
      sort: "price_asc",
      pageSize: 12
    });
  });
});

describe("cursor helpers", () => {
  it("round-trips opaque cursors", () => {
    const cursor = { v: 350000, id: "var_01" };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it("throws for edited cursors", () => {
    expect(() => decodeCursor("not-real")).toThrow("Invalid cursor");
  });
});

describe("stockStatus", () => {
  const now = new Date("2026-07-24T00:00:00.000Z");

  it.each([
    [0, "2026-07-24T00:00:00.000Z", "sold_out"],
    [1, "2026-07-24T00:00:00.000Z", "low"],
    [5, "2026-07-24T00:00:00.000Z", "low"],
    [6, "2026-07-24T00:00:00.000Z", "in_stock"],
    [0, "2026-07-25T00:00:00.000Z", "preorder"]
  ] as const)("maps %s available on %s to %s", (available, roastDate, expected) => {
    expect(stockStatus(available, new Date(roastDate), now)).toBe(expected);
  });
});

describe("availableValues", () => {
  const weight = "opt_weight";
  const grind = "opt_grind";
  const v250 = "val_250";
  const v500 = "val_500";
  const v1kg = "val_1kg";
  const whole = "val_whole";
  const phin = "val_phin";
  const espresso = "val_espresso";

  const variants = [
    variant(v250, whole),
    variant(v250, phin),
    variant(v250, espresso),
    variant(v500, whole),
    variant(v500, phin),
    variant(v500, espresso),
    variant(v1kg, whole)
  ];

  function variant(weightValue: string, grindValue: string) {
    return {
      isActive: true,
      optionValues: [
        { optionId: weight, valueId: weightValue },
        { optionId: grind, valueId: grindValue }
      ]
    };
  }

  it("disables combinations that do not exist", () => {
    const result = availableValues(variants, { [weight]: v1kg });
    expect(result[grind]).toEqual(new Set([whole]));
  });

  it("keeps all valid weights when whole-bean is selected", () => {
    const result = availableValues(variants, { [grind]: whole });
    expect(result[weight]).toEqual(new Set([v250, v500, v1kg]));
  });

  it("property: never returns a value that lacks a matching variant", () => {
    fc.assert(
      fc.property(fc.constantFrom(v250, v500, v1kg), (selectedWeight) => {
        const result = availableValues(variants, { [weight]: selectedWeight });
        for (const grindValue of result[grind] ?? []) {
          expect(
            variants.some((item) => {
              const pairs = new Map(item.optionValues.map((value) => [value.optionId, value.valueId]));
              return pairs.get(weight) === selectedWeight && pairs.get(grind) === grindValue;
            })
          ).toBe(true);
        }
      })
    );
  });
});
