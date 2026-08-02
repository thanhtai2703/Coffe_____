"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { OrderDetail } from "./order-detail";

export function OrderDetailClient({ number }: { number: string }) {
  const { data: order, isLoading, error } = useQuery({
    queryKey: queryKeys.order(number),
    queryFn: () => api.getOrder(number)
  });

  if (isLoading) return <p className="muted">Dang tai...</p>;
  if (error || !order) {
    return (
      <div className="empty-state">
        <p className="notice danger">Khong tim thay don hang nay.</p>
        <Link href="/orders/lookup">Tra cuu don khach</Link>
      </div>
    );
  }
  return <OrderDetail order={order} />;
}
