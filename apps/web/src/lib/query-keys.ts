import type { ProductFilters } from "@rangxay/contracts";

export const queryKeys = {
  products: (filters: ProductFilters) => ["products", filters] as const,
  product: (slug: string) => ["product", slug] as const,
  collections: () => ["collections"] as const,
  cart: () => ["cart"] as const,
  addresses: () => ["addresses"] as const,
  orders: () => ["orders"] as const,
  order: (number: string) => ["order", number] as const,
  subscriptions: () => ["subscriptions"] as const,
  subscription: (id: string) => ["subscription", id] as const,
  admin: {
    dashboard: () => ["admin", "dashboard"] as const,
    orders: (filters: unknown) => ["admin", "orders", filters] as const,
    order: (number: string) => ["admin", "order", number] as const,
    products: () => ["admin", "products"] as const,
    batches: () => ["admin", "batches"] as const,
    inventory: () => ["admin", "inventory"] as const,
    coupons: () => ["admin", "coupons"] as const,
    subscriptions: () => ["admin", "subscriptions"] as const
  }
};
