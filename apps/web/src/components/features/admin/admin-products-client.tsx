"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { AdminProductRow } from "@/lib/admin-types";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { DataTable, type Column } from "./data-table";

export function AdminProductsClient() {
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.products(),
    queryFn: api.admin.listProducts
  });

  const columns: Column<AdminProductRow>[] = [
    { key: "name", header: "Tên", render: (row) => <strong>{row.name}</strong> },
    { key: "slug", header: "Slug", render: (row) => <span className="muted">{row.slug}</span> },
    { key: "status", header: "Trạng thái", render: (row) => <span className={`status-badge status-${row.status}`}>{row.status}</span> },
    { key: "variant_count", header: "Variant", render: (row) => row.variant_count }
  ];

  return (
    <div className="admin-page">
      <div className="card-head-row">
        <h1>Sản phẩm</h1>
        <Link className="button" href="/admin/products/new">
          + Tạo sản phẩm
        </Link>
      </div>
      <DataTable columns={columns} rows={data ?? []} isLoading={isLoading} error={Boolean(error)} />
    </div>
  );
}
