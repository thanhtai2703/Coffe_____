"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export function CartBadge() {
  const { data } = useQuery({
    queryKey: queryKeys.cart(),
    queryFn: api.getCart
  });

  return (
    <Link className="cart-badge" href="/cart" aria-label={`Cart with ${data?.itemCount ?? 0} items`}>
      Cart
      <span>{data?.itemCount ?? 0}</span>
    </Link>
  );
}
