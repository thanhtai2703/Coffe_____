"use client";

import type { ReactNode } from "react";

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  sortable?: boolean;
};

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  isLoading,
  error,
  emptyLabel,
  sort,
  onSort,
  onRowClick
}: {
  columns: Column<T>[];
  rows: T[];
  isLoading?: boolean;
  error?: boolean;
  emptyLabel?: string;
  sort?: string;
  onSort?: (field: string) => void;
  onRowClick?: (row: T) => void;
}) {
  if (error) {
    return <div className="table-state danger">Không tải được dữ liệu.</div>;
  }
  if (isLoading) {
    return (
      <div className="table-state">
        {Array.from({ length: 5 }).map((_, i) => (
          <div className="skeleton-row" key={i} />
        ))}
      </div>
    );
  }
  if (rows.length === 0) {
    return <div className="table-state">{emptyLabel ?? "Không có dữ liệu."}</div>;
  }

  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => {
              const active = sort === col.key || sort === `-${col.key}`;
              const arrow = sort === col.key ? " ↑" : sort === `-${col.key}` ? " ↓" : "";
              return (
                <th
                  key={col.key}
                  className={col.sortable ? "sortable" : ""}
                  onClick={col.sortable && onSort ? () => onSort(col.key) : undefined}
                >
                  {col.header}
                  {active ? arrow : ""}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} onClick={onRowClick ? () => onRowClick(row) : undefined} className={onRowClick ? "clickable" : ""}>
              {columns.map((col) => (
                <td key={col.key}>{col.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
