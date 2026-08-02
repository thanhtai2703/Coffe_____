"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { AdminOrderRow } from "@rangxay/contracts";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { DataTable, type Column } from "./data-table";

const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "awaiting_payment", label: "Chờ thanh toán" },
  { value: "paid", label: "Đã thanh toán" },
  { value: "processing", label: "Đang chuẩn bị" },
  { value: "shipped", label: "Đã gửi" },
  { value: "delivered", label: "Đã giao" },
  { value: "cancelled", label: "Đã hủy" },
  { value: "refunded,partially_refunded", label: "Hoàn tiền" }
];

export function AdminOrdersClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const filters = {
    q: searchParams.get("q") ?? "",
    status: searchParams.get("status") ?? "",
    sort: searchParams.get("sort") ?? "-created_at",
    page: Number(searchParams.get("page") ?? "1"),
    pageSize: 20
  };

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.orders(filters),
    queryFn: () => api.admin.listOrders(filters),
    placeholderData: keepPreviousData
  });

  function setParam(next: Partial<Record<string, string>>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    if (!("page" in next)) params.delete("page");
    router.push(`/admin/orders?${params.toString()}`);
  }

  function toggleSort(field: string) {
    const current = searchParams.get("sort");
    setParam({ sort: current === `-${field}` ? field : `-${field}` });
  }

  const columns: Column<AdminOrderRow>[] = [
    { key: "number", header: "Số đơn", render: (row) => <strong>{row.number}</strong> },
    { key: "email", header: "Khách", render: (row) => row.email },
    { key: "total_vnd", header: "Tổng", sortable: true, render: (row) => formatVnd(row.totalVnd) },
    {
      key: "status",
      header: "Thanh toán",
      sortable: true,
      render: (row) => <span className={`status-badge status-${row.status}`}>{row.status}</span>
    },
    {
      key: "fulfillment",
      header: "Giao hàng",
      render: (row) => <span className={`status-badge status-${row.fulfillmentStatus}`}>{row.fulfillmentStatus}</span>
    },
    {
      key: "created_at",
      header: "Ngày",
      sortable: true,
      render: (row) => new Date(row.createdAt).toLocaleDateString("vi-VN")
    }
  ];

  return (
    <div className="admin-page">
      <h1>Đơn hàng</h1>
      <div className="admin-toolbar">
        <input
          placeholder="Tìm số đơn / email / SĐT"
          defaultValue={filters.q}
          onKeyDown={(e) => {
            if (e.key === "Enter") setParam({ q: (e.target as HTMLInputElement).value });
          }}
        />
        <select value={filters.status} onChange={(e) => setParam({ status: e.target.value })}>
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {(filters.q || filters.status) && (
          <button type="button" className="button secondary" onClick={() => router.push("/admin/orders")}>
            Xóa filter
          </button>
        )}
      </div>

      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        isLoading={isLoading}
        error={Boolean(error)}
        emptyLabel="Không có đơn nào khớp."
        sort={filters.sort}
        onSort={toggleSort}
        onRowClick={(row) => router.push(`/admin/orders/${row.number}`)}
      />

      {data && data.totalPages > 1 ? (
        <div className="pagination">
          <button
            type="button"
            disabled={filters.page <= 1}
            onClick={() => setParam({ page: String(filters.page - 1) })}
          >
            ← Trước
          </button>
          <span>
            Trang {data.page} / {data.totalPages} · {data.total} đơn
          </span>
          <button
            type="button"
            disabled={filters.page >= data.totalPages}
            onClick={() => setParam({ page: String(filters.page + 1) })}
          >
            Sau →
          </button>
        </div>
      ) : null}
    </div>
  );
}
