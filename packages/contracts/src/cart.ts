import { z } from "zod";

export const CartAvailability = z.enum(["ok", "insufficient", "unavailable"]);
export type CartAvailability = z.infer<typeof CartAvailability>;

export const addCartItemSchema = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().min(1).max(99)
});
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(99)
});
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

export type CartItemSnapshot = {
  id: string;
  variantId: string;
  quantity: number;
  snapshotPriceVnd: number;
  productName: string;
  variantLabel: string;
  imageUrl?: string | null | undefined;
  addedAt?: string | undefined;
};

export type VariantCartState = {
  exists: boolean;
  active: boolean;
  available: number;
  priceVnd: number;
};

export type MergeInput = {
  guestItems: CartItemSnapshot[];
  userItems: CartItemSnapshot[];
  variantState: Map<string, VariantCartState>;
};

export type MergeNotice = {
  variantId: string;
  label: string;
};

export type MergeResult = {
  items: CartItemSnapshot[];
  removed: Array<MergeNotice & { reason: "unavailable" | "archived" }>;
  adjusted: Array<MergeNotice & { from: number; to: number }>;
  priceChanges: Array<MergeNotice & { from: number; to: number }>;
};

export type CartItemResponse = {
  id: string;
  variantId: string;
  quantity: number;
  unitPriceVnd: number;
  snapshotPriceVnd: number;
  priceChanged: boolean;
  availability: CartAvailability;
  maxQuantity: number;
  productName: string;
  variantLabel: string;
  imageUrl?: string | null | undefined;
};

export type CartResponse = {
  id: string;
  status: "active" | "merged" | "converted" | "abandoned";
  currency: "VND";
  items: CartItemResponse[];
  subtotalVnd: number;
  itemCount: number;
  expiresAt: string;
};

export type CartMergeResponse = Omit<MergeResult, "items"> & {
  cart: CartResponse;
};

export function mergeCarts(input: MergeInput): MergeResult {
  const removed = new Map<string, MergeResult["removed"][number]>();
  const adjusted = new Map<string, MergeResult["adjusted"][number]>();
  const priceChanges = new Map<string, MergeResult["priceChanges"][number]>();
  const merged = new Map<string, CartItemSnapshot>();

  for (const item of [...input.userItems, ...input.guestItems]) {
    const state = input.variantState.get(item.variantId);
    const label = item.variantLabel || item.productName;

    if (!state?.exists || !state.active) {
      removed.set(item.variantId, { variantId: item.variantId, label, reason: "archived" });
      merged.delete(item.variantId);
      continue;
    }

    const existing = merged.get(item.variantId);
    const selected = existing
      ? { ...existing, quantity: Math.max(existing.quantity, item.quantity) }
      : { ...item };

    const cappedAtCartLimit = Math.min(selected.quantity, 99);
    const cappedAtAvailability =
      state.available > 0 ? Math.min(cappedAtCartLimit, state.available) : cappedAtCartLimit;

    if (cappedAtAvailability !== selected.quantity) {
      adjusted.set(item.variantId, {
        variantId: item.variantId,
        label,
        from: selected.quantity,
        to: cappedAtAvailability
      });
    }

    if (selected.snapshotPriceVnd !== state.priceVnd) {
      priceChanges.set(item.variantId, {
        variantId: item.variantId,
        label,
        from: selected.snapshotPriceVnd,
        to: state.priceVnd
      });
    }

    merged.set(item.variantId, { ...selected, quantity: cappedAtAvailability });
  }

  return {
    items: [...merged.values()].sort((a, b) => a.addedAt?.localeCompare(b.addedAt ?? "") ?? 0),
    removed: [...removed.values()],
    adjusted: [...adjusted.values()],
    priceChanges: [...priceChanges.values()]
  };
}

export function cartItemAvailability(quantity: number, available: number, active: boolean): CartAvailability {
  if (!active || available <= 0) return "unavailable";
  if (quantity > available) return "insufficient";
  return "ok";
}

export function applyCartQuantityLocally(cart: CartResponse | undefined, itemId: string, quantity: number) {
  if (!cart) return cart;
  const items =
    quantity === 0
      ? cart.items.filter((item) => item.id !== itemId)
      : cart.items.map((item) => (item.id === itemId ? { ...item, quantity } : item));

  return {
    ...cart,
    items,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotalVnd: items.reduce((total, item) => total + item.unitPriceVnd * item.quantity, 0)
  };
}
