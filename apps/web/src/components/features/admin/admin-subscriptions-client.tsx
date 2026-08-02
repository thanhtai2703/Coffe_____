"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminSubscriptionRow } from "@/lib/admin-types";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { DataTable, type Column } from "./data-table";

export function AdminSubscriptionsClient() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.subscriptions(),
    queryFn: api.admin.listSubscriptions
  });

  const retry = useMutation({
    mutationFn: (id: string) => api.admin.retrySubscription(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.subscriptions() })
  });

  const columns: Column<AdminSubscriptionRow>[] = [
    { key: "email", header: "Khách", render: (row) => <strong>{row.email}</strong> },
    {
      key: "interval",
      header: "Tần suất",
      render: (row) => (row.interval_unit === "month" ? "Mỗi tháng" : "Mỗi tuần")
    },
    { key: "status", header: "Trạng thái", render: (row) => <span className={`status-badge status-${row.status}`}>{row.status}</span> },
    { key: "current_cycle", header: "Kỳ", render: (row) => row.current_cycle },
    { key: "next", header: "Kỳ tới", render: (row) => new Date(row.next_billing_at).toLocaleDateString("vi-VN") },
    { key: "mrr", header: "MRR", render: (row) => formatVnd(row.mrr_vnd) },
    {
      key: "actions",
      header: "",
      render: (row) =>
        row.status === "past_due" ? (
          <button
            type="button"
            className="link-button"
            onClick={(e) => {
              e.stopPropagation();
              retry.mutate(row.id);
            }}
          >
            Thử charge lại
          </button>
        ) : null
    }
  ];

  return (
    <div className="admin-page">
      <h1>Đăng ký định kỳ</h1>
      <DataTable columns={columns} rows={data ?? []} isLoading={isLoading} error={Boolean(error)} emptyLabel="Chưa có đăng ký nào." />
    </div>
  );
}
