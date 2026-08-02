import type {
  AddressInput,
  AddressPatchInput,
  AddressResponse,
  Collection,
  CollectionDetail,
  AddCartItemInput,
  ErrorCode,
  ErrorEnvelope,
  AuthResponse,
  CartMergeResponse,
  CartResponse,
  CreateOrderInput,
  CreateOrderResponse,
  LoginInput,
  OrderLookupInput,
  OrderResponse,
  ProductDetail,
  ProductFilters,
  ProductListResponse,
  RegisterInput,
  UpdateCartItemInput,
  AdminOrderFilters,
  AdminOrderRow,
  CouponBuilderInput,
  CreateBatchInput,
  CreateFulfillmentInput,
  CreateProductInput,
  DashboardStats,
  InventoryRow,
  OrderNoteInput,
  Paginated,
  RefundInput,
  UpdateAllocationInput,
  UpdateVariantInput,
  CancelSubscriptionInput,
  ChangeItemsInput,
  CreateSubscriptionInput,
  RescheduleInput,
  SearchResult,
  SubscriptionResponse
} from "@rangxay/contracts";
import type {
  AdminBatchRow,
  AdminCouponRow,
  AdminOrderDetail,
  AdminProductRow,
  AdminSubscriptionRow
} from "@/lib/admin-types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/v1";
let accessToken: string | undefined;

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
    public readonly status?: number
  ) {
    super(message);
  }
}

export const api = {
  setAccessToken(token: string | undefined) {
    accessToken = token;
  },
  getAccessToken() {
    return accessToken;
  },
  register(input: RegisterInput) {
    return fetchJson<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  login(input: LoginInput) {
    return fetchJson<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  refresh() {
    return fetchJson<AuthResponse>("/auth/refresh", {
      method: "POST"
    });
  },
  logout() {
    return fetchJson<{ ok: true }>("/auth/logout", {
      method: "POST"
    });
  },
  me() {
    return fetchJson<AuthResponse["user"]>("/auth/me");
  },
  getCart() {
    return fetchJson<CartResponse>("/cart", {
      cache: "no-store"
    });
  },
  addCartItem(input: AddCartItemInput) {
    return fetchJson<CartResponse>("/cart/items", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  updateCartItem(itemId: string, input: UpdateCartItemInput) {
    return fetchJson<CartResponse>(`/cart/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    });
  },
  deleteCartItem(itemId: string) {
    return fetchJson<CartResponse>(`/cart/items/${itemId}`, {
      method: "DELETE"
    });
  },
  clearCart() {
    return fetchJson<CartResponse>("/cart", {
      method: "DELETE"
    });
  },
  mergeCart() {
    return fetchJson<CartMergeResponse>("/cart/merge", {
      method: "POST"
    });
  },
  getAddresses() {
    return fetchJson<AddressResponse[]>("/addresses", {
      cache: "no-store"
    });
  },
  createAddress(input: AddressInput) {
    return fetchJson<AddressResponse>("/addresses", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  updateAddress(id: string, input: AddressPatchInput) {
    return fetchJson<AddressResponse>(`/addresses/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    });
  },
  deleteAddress(id: string) {
    return fetchJson<{ ok: true }>(`/addresses/${id}`, {
      method: "DELETE"
    });
  },
  createOrder(input: CreateOrderInput, idempotencyKey: string) {
    return fetchJson<CreateOrderResponse>("/orders", {
      method: "POST",
      body: JSON.stringify(input),
      headers: { "idempotency-key": idempotencyKey }
    });
  },
  getOrder(number: string) {
    return fetchJson<OrderResponse>(`/orders/${number}`, { cache: "no-store" });
  },
  listOrders() {
    return fetchJson<{ items: OrderResponse[] }>("/orders", { cache: "no-store" });
  },
  lookupOrder(input: OrderLookupInput) {
    return fetchJson<OrderResponse>("/orders/lookup", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  simulatePayment(input: { orderId: string; paymentRef: string; type?: string; amountVnd?: number }) {
    return fetchJson<{ received: true }>("/payments/simulate", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  admin: {
    dashboard() {
      return fetchJson<DashboardStats>("/admin/dashboard", { cache: "no-store" });
    },
    listOrders(filters: Partial<AdminOrderFilters>) {
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.status) params.set("status", filters.status);
      if (filters.sort) params.set("sort", filters.sort);
      if (filters.page) params.set("page", String(filters.page));
      if (filters.pageSize) params.set("pageSize", String(filters.pageSize));
      const qs = params.toString();
      return fetchJson<Paginated<AdminOrderRow>>(`/admin/orders${qs ? `?${qs}` : ""}`, { cache: "no-store" });
    },
    orderDetail(number: string) {
      return fetchJson<AdminOrderDetail>(`/admin/orders/${number}`, { cache: "no-store" });
    },
    fulfill(number: string, input: CreateFulfillmentInput) {
      return fetchJson<AdminOrderDetail>(`/admin/orders/${number}/fulfillments`, {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    refund(number: string, input: RefundInput) {
      return fetchJson<AdminOrderDetail>(`/admin/orders/${number}/refunds`, {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    cancelOrder(number: string) {
      return fetchJson<AdminOrderDetail>(`/admin/orders/${number}/cancel`, { method: "POST" });
    },
    addNote(number: string, input: OrderNoteInput) {
      return fetchJson<AdminOrderDetail>(`/admin/orders/${number}/notes`, {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    listProducts() {
      return fetchJson<AdminProductRow[]>("/admin/products", { cache: "no-store" });
    },
    createProduct(input: CreateProductInput) {
      return fetchJson<{ id: string; slug: string }>("/admin/products", {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    updateVariant(id: string, input: UpdateVariantInput) {
      return fetchJson<{ variantId: string; cartsAffected: number }>(`/admin/variants/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input)
      });
    },
    suggestSku(code: string, values: string[]) {
      return fetchJson<{ sku: string }>(`/admin/sku?code=${encodeURIComponent(code)}&values=${encodeURIComponent(values.join(","))}`, {
        cache: "no-store"
      });
    },
    listBatches() {
      return fetchJson<AdminBatchRow[]>("/admin/batches", { cache: "no-store" });
    },
    createBatch(input: CreateBatchInput) {
      return fetchJson<{ id: string }>("/admin/batches", { method: "POST", body: JSON.stringify(input) });
    },
    updateAllocation(id: string, input: UpdateAllocationInput) {
      return fetchJson<{ allocationId: string; quantity: number }>(`/admin/allocations/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input)
      });
    },
    inventory() {
      return fetchJson<InventoryRow[]>("/admin/inventory", { cache: "no-store" });
    },
    listCoupons() {
      return fetchJson<AdminCouponRow[]>("/admin/coupons", { cache: "no-store" });
    },
    createCoupon(input: CouponBuilderInput) {
      return fetchJson<{ id: string }>("/admin/coupons", { method: "POST", body: JSON.stringify(input) });
    },
    toggleCoupon(id: string, isActive: boolean) {
      return fetchJson<{ id: string; isActive: boolean }>(`/admin/coupons/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive })
      });
    },
    listSubscriptions() {
      return fetchJson<AdminSubscriptionRow[]>("/admin/subscriptions", { cache: "no-store" });
    },
    retrySubscription(id: string) {
      return fetchJson<{ ok: boolean }>(`/admin/subscriptions/${id}/retry`, { method: "POST" });
    }
  },
  search(query: string) {
    return fetchJson<{ items: SearchResult[] }>(`/search?q=${encodeURIComponent(query)}`, { cache: "no-store" });
  },
  createSubscription(input: CreateSubscriptionInput) {
    return fetchJson<SubscriptionResponse>("/subscriptions", { method: "POST", body: JSON.stringify(input) });
  },
  listSubscriptions() {
    return fetchJson<{ items: SubscriptionResponse[] }>("/subscriptions", { cache: "no-store" });
  },
  getSubscription(id: string) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}`, { cache: "no-store" });
  },
  skipSubscription(id: string) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}/skip`, { method: "POST" });
  },
  pauseSubscription(id: string) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}/pause`, { method: "POST" });
  },
  resumeSubscription(id: string) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}/resume`, { method: "POST" });
  },
  changeSubscriptionItems(id: string, input: ChangeItemsInput) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}/items`, { method: "POST", body: JSON.stringify(input) });
  },
  rescheduleSubscription(id: string, input: RescheduleInput) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}/reschedule`, { method: "POST", body: JSON.stringify(input) });
  },
  cancelSubscription(id: string, input: CancelSubscriptionInput) {
    return fetchJson<SubscriptionResponse>(`/subscriptions/${id}/cancel`, { method: "POST", body: JSON.stringify(input) });
  },
  getProducts(filters: Partial<ProductFilters> = {}, init?: RequestInit) {
    return fetchJson<ProductListResponse>(`/products${toQuery(filters)}`, {
      next: { revalidate: 300, tags: ["products"] },
      ...init
    });
  },
  getProduct(slug: string, init?: RequestInit) {
    return fetchJson<ProductDetail>(`/products/${slug}`, {
      next: { revalidate: 300, tags: [`product:${slug}`] },
      ...init
    });
  },
  getCollections(init?: RequestInit) {
    return fetchJson<Collection[]>("/collections", {
      next: { revalidate: 300, tags: ["collections"] },
      ...init
    });
  },
  getCollection(slug: string, filters: Partial<ProductFilters> = {}, init?: RequestInit) {
    return fetchJson<CollectionDetail>(`/collections/${slug}${toQuery(filters)}`, {
      next: { revalidate: 300, tags: [`collection:${slug}`] },
      ...init
    });
  }
};

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init?.headers
    },
    ...init
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as ErrorEnvelope | undefined;
    if (body?.error) {
      throw new ApiError(body.error.code, body.error.message, body.error.details, response.status);
    }
    throw new ApiError("CONFLICT", `Request failed with ${response.status}`, undefined, response.status);
  }

  return response.json() as Promise<T>;
}

function toQuery(filters: Partial<ProductFilters>) {
  const params = new URLSearchParams();
  if (filters.collection) params.set("collection", filters.collection);
  if (filters.roastLevel?.length) params.set("roast_level", filters.roastLevel.join(","));
  if (filters.process?.length) params.set("process", filters.process.join(","));
  if (filters.priceMin !== undefined) params.set("price_min", String(filters.priceMin));
  if (filters.priceMax !== undefined) params.set("price_max", String(filters.priceMax));
  if (filters.inStock !== undefined) params.set("in_stock", String(filters.inStock));
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.cursor) params.set("cursor", filters.cursor);
  if (filters.pageSize) params.set("page_size", String(filters.pageSize));
  const value = params.toString();
  return value ? `?${value}` : "";
}
