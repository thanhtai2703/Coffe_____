"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

export function CartDrawer() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: queryKeys.cart(),
    queryFn: api.getCart,
    enabled: open
  });

  useEffect(() => {
    const listener = () => setOpen(true);
    window.addEventListener("cart:open", listener);
    return () => window.removeEventListener("cart:open", listener);
  }, []);

  if (!open) return null;

  return (
    <div className="drawer-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <aside className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-drawer-title" onClick={(event) => event.stopPropagation()}>
        <div className="drawer-head">
          <h2 id="cart-drawer-title">Gio hang</h2>
          <button className="icon-button" type="button" onClick={() => setOpen(false)} aria-label="Close cart">
            x
          </button>
        </div>
        {data?.items.length ? (
          <div className="drawer-items">
            {data.items.map((item) => (
              <div className="drawer-item" key={item.id}>
                <strong>{item.productName}</strong>
                <span className="muted">
                  {item.variantLabel} x {item.quantity}
                </span>
                <span>{formatVnd(item.unitPriceVnd * item.quantity)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">Gio hang dang trong.</p>
        )}
        <div className="drawer-total">
          <span>Tam tinh</span>
          <strong>{formatVnd(data?.subtotalVnd ?? 0)}</strong>
        </div>
        <Link className="button" href="/cart" onClick={() => setOpen(false)}>
          Xem gio hang
        </Link>
      </aside>
    </div>
  );
}
