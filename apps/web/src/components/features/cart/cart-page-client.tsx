"use client";

import { useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applyCartQuantityLocally, type CartResponse } from "@rangxay/contracts";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

export function CartPageClient() {
  const queryClient = useQueryClient();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const { data: cart, isLoading } = useQuery({
    queryKey: queryKeys.cart(),
    queryFn: api.getCart
  });

  const updateMutation = useMutation({
    mutationFn: ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      api.updateCartItem(itemId, { quantity }),
    onSuccess: (nextCart) => queryClient.setQueryData(queryKeys.cart(), nextCart),
    onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.cart() })
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteCartItem,
    onSuccess: (nextCart) => queryClient.setQueryData(queryKeys.cart(), nextCart)
  });

  const clearMutation = useMutation({
    mutationFn: api.clearCart,
    onSuccess: (nextCart) => queryClient.setQueryData(queryKeys.cart(), nextCart)
  });

  function scheduleQuantity(itemId: string, quantity: number) {
    queryClient.setQueryData<CartResponse>(queryKeys.cart(), (old) => applyCartQuantityLocally(old, itemId, quantity));
    const existing = timers.current.get(itemId);
    if (existing) clearTimeout(existing);
    timers.current.set(
      itemId,
      setTimeout(() => updateMutation.mutate({ itemId, quantity }), 250)
    );
  }

  if (isLoading) {
    return <p className="muted">Dang tai gio hang...</p>;
  }

  if (!cart?.items.length) {
    return (
      <div className="empty-state">
        <h1>Gio hang dang trong</h1>
        <Link className="button" href="/products">
          Chon ca phe
        </Link>
      </div>
    );
  }

  return (
    <div className="cart-layout">
      <div className="cart-lines">
        {cart.items.map((item) => (
          <article className="cart-line" key={item.id}>
            {item.imageUrl ? (
              <Image src={item.imageUrl} alt="" width={96} height={96} sizes="96px" />
            ) : (
              <div className="image-fallback" />
            )}
            <div className="cart-line-main">
              <strong>{item.productName}</strong>
              <span className="muted">{item.variantLabel}</span>
              {item.priceChanged ? (
                <span className="notice">
                  Gia doi: {formatVnd(item.snapshotPriceVnd)} to {formatVnd(item.unitPriceVnd)}
                </span>
              ) : null}
              {item.availability === "unavailable" ? (
                <span className="notice danger">San pham nay hien khong the checkout.</span>
              ) : null}
              {item.availability === "insufficient" ? (
                <span className="notice danger">Chi con {item.maxQuantity} san pham.</span>
              ) : null}
            </div>
            <div className="qty-control">
              <button type="button" onClick={() => scheduleQuantity(item.id, Math.max(0, item.quantity - 1))}>
                -
              </button>
              <span>{item.quantity}</span>
              <button
                type="button"
                disabled={item.maxQuantity > 0 && item.quantity >= item.maxQuantity}
                onClick={() => scheduleQuantity(item.id, Math.min(99, item.quantity + 1))}
              >
                +
              </button>
            </div>
            <strong>{formatVnd(item.unitPriceVnd * item.quantity)}</strong>
            <button className="link-button danger" type="button" onClick={() => deleteMutation.mutate(item.id)}>
              Remove
            </button>
          </article>
        ))}
      </div>
      <aside className="cart-summary">
        <h2>Tong ket</h2>
        <div className="meta-row">
          <span>{cart.itemCount} item</span>
          <strong>{formatVnd(cart.subtotalVnd)}</strong>
        </div>
        <Link
          className={`button${cart.items.some((item) => item.availability !== "ok") ? " disabled" : ""}`}
          href="/checkout"
          aria-disabled={cart.items.some((item) => item.availability !== "ok")}
        >
          Checkout
        </Link>
        <button className="button secondary" type="button" onClick={() => clearMutation.mutate()}>
          Xoa gio hang
        </button>
      </aside>
    </div>
  );
}
