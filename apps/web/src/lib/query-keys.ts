import type { ProductFilters } from "@rangxay/contracts";

export const queryKeys = {
  products: (filters: ProductFilters) => ["products", filters] as const,
  product: (slug: string) => ["product", slug] as const,
  collections: () => ["collections"] as const,
  cart: () => ["cart"] as const,
  addresses: () => ["addresses"] as const
};
