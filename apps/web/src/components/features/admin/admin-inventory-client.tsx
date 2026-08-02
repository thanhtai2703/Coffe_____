"use client";

import { useQuery } from "@tanstack/react-query";
import type { InventoryRow } from "@rangxay/contracts";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

const STATUS_ICON: Record<InventoryRow["status"], string> = {
  in_stock: "",
  low: "⚠ sắp hết",
  sold_out: "✕ hết hàng",
  preorder: "◔ pre-order"
};

export function AdminInventoryClient() {
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.inventory(),
    queryFn: api.admin.inventory
  });

  if (isLoading) return <div className="table-state">Đang tải...</div>;
  if (error) return <div className="table-state danger">Không tải được tồn kho.</div>;

  return (
    <div className="admin-page">
      <h1>Tồn kho</h1>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th>Lô (rang)</th>
              <th>Cấp</th>
              <th>Giữ</th>
              <th>Đã bán</th>
              <th>Còn</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((row) => (
              <tr key={`${row.variantId}-${row.batchId}`} className={`inv-${row.status}`}>
                <td>
                  <strong>{row.productName}</strong>
                  <div className="muted">{row.variantLabel}</div>
                </td>
                <td>
                  {row.batchCode} <span className="muted">({row.roastDate})</span>
                </td>
                <td>{row.allocated}</td>
                <td>{row.reserved}</td>
                <td>{row.sold}</td>
                <td>
                  {row.available} {STATUS_ICON[row.status] ? <span className="notice">{STATUS_ICON[row.status]}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
