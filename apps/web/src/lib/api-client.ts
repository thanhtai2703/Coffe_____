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
  LoginInput,
  ProductDetail,
  ProductFilters,
  ProductListResponse,
  RegisterInput,
  UpdateCartItemInput
} from "@rangxay/contracts";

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
