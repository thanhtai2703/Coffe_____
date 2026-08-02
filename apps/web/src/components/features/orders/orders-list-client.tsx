"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

export function OrdersListClient() {
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.orders(),
    queryFn: api.listOrders
  });

  if (isLoading) return <p className="muted">Dang tai...</p>;
  if (error instanceof ApiError && error.code === "UNAUTHENTICATED") {
    return (
      <div className="empty-state">
        <p>Ban can dang nhap de xem don hang.</p>
        <Link className="button" href="/login">
          Dang nhap
        </Link>
        <p className="muted">
          Mua voi tu cach khach? <Link href="/orders/lookup">Tra cuu don hang</Link>
        </p>
      </div>
    );
  }
  if (!data?.items.length) {
    return (
      <div className="empty-state">
        <p>Ban chua co don hang nao.</p>
        <Link className="button" href="/products">
          Bat dau mua sam
        </Link>
      </div>
    );
  }

  return (
    <ul className="orders-list">
      {data.items.map((order) => (
        <li key={order.id}>
          <Link href={`/orders/${order.number}`} className="orders-list-item">
            <div>
              <strong>{order.number}</strong>
              <span className="muted">{new Date(order.createdAt).toLocaleDateString("vi-VN")}</span>
            </div>
            <span className={`status-badge status-${order.status}`}>{order.status}</span>
            <strong>{formatVnd(order.totalVnd)}</strong>
          </Link>
        </li>
      ))}
    </ul>
  );
}
