"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

const STATUS_LABEL: Record<string, string> = {
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  past_due: "Quá hạn thanh toán",
  cancelled: "Đã hủy",
  expired: "Hết hạn"
};

export function SubscriptionsListClient() {
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.subscriptions(),
    queryFn: api.listSubscriptions
  });

  if (isLoading) return <p className="muted">Đang tải...</p>;
  if (error instanceof ApiError && error.code === "UNAUTHENTICATED") {
    return (
      <div className="empty-state">
        <p>Bạn cần đăng nhập để xem đăng ký.</p>
        <Link className="button" href="/login">
          Đăng nhập
        </Link>
      </div>
    );
  }
  if (!data?.items.length) {
    return (
      <div className="empty-state">
        <p>Bạn chưa có đăng ký nào.</p>
        <Link className="button" href="/products">
          Xem cà phê
        </Link>
      </div>
    );
  }

  return (
    <ul className="orders-list">
      {data.items.map((sub) => (
        <li key={sub.id}>
          <Link href={`/account/subscriptions/${sub.id}`} className="orders-list-item">
            <div>
              <strong>{sub.items.map((i) => i.productName).join(", ")}</strong>
              <span className="muted">
                {sub.intervalUnit === "month" ? "Mỗi tháng" : "Mỗi tuần"} · kỳ tới{" "}
                {new Date(sub.nextBillingAt).toLocaleDateString("vi-VN")}
              </span>
            </div>
            <span className={`status-badge status-${sub.status}`}>{STATUS_LABEL[sub.status] ?? sub.status}</span>
            <strong>{formatVnd(sub.estimatedTotalVnd)}</strong>
          </Link>
        </li>
      ))}
    </ul>
  );
}
