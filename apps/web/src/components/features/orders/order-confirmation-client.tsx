"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { OrderDetail } from "./order-detail";

export function OrderConfirmationClient({ number }: { number: string }) {
  const { data: order, isLoading, error } = useQuery({
    queryKey: queryKeys.order(number),
    queryFn: () => api.getOrder(number),
    // Webhook is the source of truth; poll briefly until status leaves awaiting.
    refetchInterval: (query) =>
      query.state.data && query.state.data.status !== "awaiting_payment" ? false : 1500
  });

  if (isLoading) return <p className="muted">Dang tai don hang...</p>;
  if (error || !order) return <p className="notice danger">Khong tim thay don hang.</p>;

  return (
    <div className="confirmation">
      {order.status === "awaiting_payment" ? (
        <div className="notice">Dang cho xac nhan thanh toan tu he thong...</div>
      ) : (
        <div className="notice success">
          <h2>Cam on ban!</h2>
          <p>Don hang {order.number} da duoc ghi nhan.</p>
        </div>
      )}
      <OrderDetail order={order} />
      <div className="confirmation-actions">
        <Link className="button secondary" href="/products">
          Tiep tuc mua sam
        </Link>
        <Link className="button" href="/orders">
          Xem don cua toi
        </Link>
      </div>
    </div>
  );
}
