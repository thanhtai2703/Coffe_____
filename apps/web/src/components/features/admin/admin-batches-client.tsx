"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateBatchInput } from "@rangxay/contracts";
import type { AdminBatchRow } from "@/lib/admin-types";
import { api, ApiError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

function plusDays(date: string, days: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function AdminBatchesClient() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.batches(),
    queryFn: api.admin.listBatches
  });

  return (
    <div className="admin-page">
      <div className="card-head-row">
        <h1>Lô rang</h1>
        <button type="button" className="button" onClick={() => setOpen((v) => !v)}>
          {open ? "Đóng" : "+ Tạo lô"}
        </button>
      </div>

      {open ? <BatchForm onDone={() => { setOpen(false); queryClient.invalidateQueries({ queryKey: queryKeys.admin.batches() }); }} /> : null}

      {isLoading ? (
        <div className="table-state">Đang tải...</div>
      ) : error ? (
        <div className="table-state danger">Không tải được lô.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã lô</th>
                <th>Sản phẩm</th>
                <th>Ngày rang</th>
                <th>HSD</th>
                <th>Trạng thái</th>
                <th>Tổng cấp</th>
              </tr>
            </thead>
            <tbody>
              {(data ?? []).map((row: AdminBatchRow) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.code}</strong>
                  </td>
                  <td>{row.product_name}</td>
                  <td>{row.roast_date}</td>
                  <td>{row.best_before}</td>
                  <td>
                    <span className={`status-badge status-${row.status}`}>{row.status}</span>
                  </td>
                  <td>{row.allocated}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function BatchForm({ onDone }: { onDone: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [productId, setProductId] = useState("");
  const [code, setCode] = useState("");
  const [roastDate, setRoastDate] = useState(today);
  const [bestBefore, setBestBefore] = useState(plusDays(today, 60));
  const [note, setNote] = useState("");
  const [allocations, setAllocations] = useState<Array<{ variantId: string; quantity: number }>>([
    { variantId: "", quantity: 0 }
  ]);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      const input: CreateBatchInput = {
        productId,
        code,
        roastDate,
        bestBefore,
        note: note || undefined,
        status: new Date(roastDate) > new Date() ? "planned" : "roasted",
        allocations: allocations.filter((a) => a.variantId)
      };
      return api.admin.createBatch(input);
    },
    onSuccess: onDone,
    onError: (err) => setError(err instanceof ApiError ? err.message : "Không tạo được lô")
  });

  return (
    <form
      className="admin-card"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        mutation.mutate();
      }}
    >
      <div className="wizard-grid">
        <label>
          Product ID
          <input value={productId} onChange={(e) => setProductId(e.target.value)} placeholder="prd_..." />
        </label>
        <label>
          Mã lô
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="B2026-W31-CAUDAT" />
        </label>
        <label>
          Ngày rang
          <input type="date" value={roastDate} onChange={(e) => { setRoastDate(e.target.value); setBestBefore(plusDays(e.target.value, 60)); }} />
        </label>
        <label>
          Hạn dùng
          <input type="date" value={bestBefore} onChange={(e) => setBestBefore(e.target.value)} />
        </label>
        <label className="span-2">
          Ghi chú
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>

      <h3>Phân bổ cho variant</h3>
      {allocations.map((alloc, i) => (
        <div className="option-row" key={i}>
          <input
            placeholder="variant id (var_...)"
            value={alloc.variantId}
            onChange={(e) => {
              const next = [...allocations];
              next[i] = { ...alloc, variantId: e.target.value };
              setAllocations(next);
            }}
          />
          <input
            type="number"
            min={0}
            value={alloc.quantity}
            onChange={(e) => {
              const next = [...allocations];
              next[i] = { ...alloc, quantity: Number(e.target.value) };
              setAllocations(next);
            }}
          />
          <button type="button" className="link-button danger" onClick={() => setAllocations(allocations.filter((_, j) => j !== i))}>
            Xóa
          </button>
        </div>
      ))}
      <button type="button" className="button secondary" onClick={() => setAllocations([...allocations, { variantId: "", quantity: 0 }])}>
        + Thêm dòng
      </button>

      {error ? <p className="notice danger">{error}</p> : null}
      <div className="wizard-actions">
        <button type="submit" className="button" disabled={mutation.isPending || !productId || !code}>
          Tạo lô
        </button>
      </div>
    </form>
  );
}
