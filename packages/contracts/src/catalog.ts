import { z } from "zod";

export const RoastLevel = z.enum(["light", "medium", "medium_dark", "dark"]);
export type RoastLevel = z.infer<typeof RoastLevel>;

export const CoffeeProcess = z.enum(["washed", "natural", "honey"]);
export type CoffeeProcess = z.infer<typeof CoffeeProcess>;

export const ProductSort = z.enum(["newest", "price_asc", "price_desc"]);
export type ProductSort = z.infer<typeof ProductSort>;

export const StockStatus = z.enum(["in_stock", "low", "preorder", "sold_out"]);
export type StockStatus = z.infer<typeof StockStatus>;

const intString = z
  .string()
  .trim()
  .regex(/^\d+$/)
  .transform((value) => Number.parseInt(value, 10));

const commaList = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    if (Array.isArray(value)) return value.flatMap((item) => String(item).split(","));
    if (typeof value === "string") return value.split(",");
    return [];
  }, z.array(schema).catch([]));

export const productFilterSchema = z.object({
  collection: z.string().trim().min(1).optional(),
  roastLevel: z.array(RoastLevel).default([]),
  process: z.array(CoffeeProcess).default([]),
  priceMin: z.number().int().min(0).optional(),
  priceMax: z.number().int().min(0).optional(),
  inStock: z.boolean().optional(),
  sort: ProductSort.default("newest"),
  cursor: z.string().optional(),
  pageSize: z.number().int().min(1).max(48).catch(24).default(24)
});

export type ProductFilters = z.infer<typeof productFilterSchema>;

export function parseProductFilters(
  input: Record<string, string | string[] | undefined>
): ProductFilters {
  const raw = {
    collection: single(input.collection),
    roastLevel: commaList(RoastLevel).parse(input.roast_level),
    process: commaList(CoffeeProcess).parse(input.process),
    priceMin: parseOptionalInt(input.price_min),
    priceMax: parseOptionalInt(input.price_max),
    inStock: parseOptionalBoolean(input.in_stock),
    sort: ProductSort.catch("newest").parse(single(input.sort)),
    cursor: single(input.cursor),
    pageSize: parseOptionalInt(input.page_size)
  };

  const parsed = productFilterSchema.parse(raw);
  if (
    parsed.priceMin !== undefined &&
    parsed.priceMax !== undefined &&
    parsed.priceMin > parsed.priceMax
  ) {
    return { ...parsed, priceMin: parsed.priceMax, priceMax: parsed.priceMin };
  }
  return parsed;
}

function single(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseOptionalInt(value: string | string[] | undefined): number | undefined {
  const item = single(value);
  if (!item) return undefined;
  const parsed = intString.safeParse(item);
  return parsed.success ? parsed.data : undefined;
}

function parseOptionalBoolean(value: string | string[] | undefined): boolean | undefined {
  const item = single(value);
  if (item === "true") return true;
  if (item === "false") return false;
  return undefined;
}

export type Cursor = {
  v: string | number;
  id: string;
};

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeCursor(value: string): Cursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;
    const cursor = z.object({ v: z.union([z.string(), z.number()]), id: z.string() }).parse(parsed);
    return cursor;
  } catch {
    throw new Error("Invalid cursor");
  }
}

export function stockStatus(available: number, roastDate: Date, now = new Date()): StockStatus {
  if (roastDate > now) return "preorder";
  if (available <= 0) return "sold_out";
  if (available <= 5) return "low";
  return "in_stock";
}

export type ProductOption = {
  id: string;
  name: string;
  position: number;
  values: ProductOptionValue[];
};

export type ProductOptionValue = {
  id: string;
  optionId: string;
  value: string;
  position: number;
};

export type VariantOptionValue = {
  optionId: string;
  optionName: string;
  valueId: string;
  value: string;
};

export type VariantSummary = {
  id: string;
  sku: string;
  priceVnd: number;
  compareAtVnd?: number | null;
  weightGram: number;
  isActive: boolean;
  optionValues: VariantOptionValue[];
  availability: VariantAvailability;
};

export type VariantAvailability = {
  available: number;
  status: StockStatus;
  batch?: {
    id: string;
    code: string;
    roastDate: string;
    bestBefore: string;
  } | undefined;
};

export type ProductImage = {
  id: string;
  url: string;
  alt: string;
  width: number;
  height: number;
  position: number;
  variantId?: string | null | undefined;
};

export type ProductCard = {
  id: string;
  slug: string;
  name: string;
  origin?: string | null;
  process?: CoffeeProcess | null;
  roastLevel?: RoastLevel | null;
  tastingNotes: string[];
  priceFromVnd: number;
  image?: ProductImage | undefined;
  activeBatch?: VariantAvailability["batch"] | undefined;
  stockStatus: StockStatus;
};

export type ProductDetail = ProductCard & {
  description: string;
  variety?: string | null;
  altitudeM?: number | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  options: ProductOption[];
  variants: VariantSummary[];
  images: ProductImage[];
  relatedProducts: ProductCard[];
};

export type PageInfo = {
  nextCursor?: string | undefined;
  hasNextPage: boolean;
};

export type ProductFacets = {
  roastLevel: Array<{ value: RoastLevel; count: number }>;
  process: Array<{ value: CoffeeProcess; count: number }>;
  tastingNotes: Array<{ value: string; count: number }>;
  price: { min: number; max: number };
};

export type ProductListResponse = {
  items: ProductCard[];
  pageInfo: PageInfo;
  facets: ProductFacets;
};

export type Collection = {
  id: string;
  slug: string;
  name: string;
  description: string;
  position: number;
};

export type CollectionDetail = Collection & {
  products: ProductListResponse;
};

export function availableValues(
  variants: Array<{ isActive: boolean; optionValues: Array<{ optionId: string; valueId: string }> }>,
  selected: Record<string, string>
): Record<string, Set<string>> {
  const optionIds = new Set<string>();
  for (const variant of variants) {
    for (const value of variant.optionValues) optionIds.add(value.optionId);
  }

  const result: Record<string, Set<string>> = {};
  for (const optionId of optionIds) {
    result[optionId] = new Set<string>();
    const selectedExceptCurrent = Object.fromEntries(
      Object.entries(selected).filter(([id]) => id !== optionId)
    );

    for (const variant of variants) {
      if (!variant.isActive) continue;
      const valuesByOption = new Map(
        variant.optionValues.map((value) => [value.optionId, value.valueId])
      );
      const matchesOtherSelections = Object.entries(selectedExceptCurrent).every(
        ([selectedOptionId, selectedValueId]) => valuesByOption.get(selectedOptionId) === selectedValueId
      );
      if (!matchesOtherSelections) continue;

      const valueId = valuesByOption.get(optionId);
      if (valueId) result[optionId].add(valueId);
    }
  }
  return result;
}
