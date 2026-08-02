"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeCoupon, type CouponBuilderInput, type CouponType } from "@rangxay/contracts";
import type { AdminCouponRow } from "@/lib/admin-types";
import { api, ApiError } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

export function AdminCouponsClient() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.coupons(),
    queryFn: api.admin.listCoupons
  });

  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => api.admin.toggleCoupon(id, isActive),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.coupons() })
  });

  return (
    <div className="admin-page">
      <div className="card-head-row">
        <h1>Coupon</h1>
        <button type="button" className="button" onClick={() => setOpen((v) => !v)}>
          {open ? "Đóng" : "+ Tạo coupon"}
        </button>
      </div>

      {open ? (
        <CouponBuilder
          onDone={() => {
            setOpen(false);
            queryClient.invalidateQueries({ queryKey: queryKeys.admin.coupons() });
          }}
        />
      ) : null}

      {isLoading ? (
        <div className="table-state">Đang tải...</div>
      ) : error ? (
        <div className="table-state danger">Không tải được coupon.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Mô tả</th>
                <th>Đã dùng</th>
                <th>Tổng giảm</th>
                <th>Hoạt động</th>
              </tr>
            </thead>
            <tbody>
              {(data ?? []).map((coupon: AdminCouponRow) => (
                <tr key={coupon.id}>
                  <td>
                    <strong>{coupon.code}</strong>
                  </td>
                  <td className="muted">{coupon.description}</td>
                  <td>
                    {coupon.usedCount}
                    {coupon.usageLimitTotal ? ` / ${coupon.usageLimitTotal}` : ""}
                  </td>
                  <td>{formatVnd(coupon.totalDiscountedVnd)}</td>
                  <td>
                    <button
                      type="button"
                      className={`link-button ${coupon.isActive ? "" : "danger"}`}
                      onClick={() => toggle.mutate({ id: coupon.id, isActive: !coupon.isActive })}
                    >
                      {coupon.isActive ? "Đang bật" : "Đang tắt"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CouponBuilder({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [type, setType] = useState<CouponType>("percentage");
  const [value, setValue] = useState(10);
  const [minSubtotalVnd, setMinSubtotalVnd] = useState(0);
  const [maxDiscountVnd, setMaxDiscountVnd] = useState<number | null>(null);
  const [usageLimitTotal, setUsageLimitTotal] = useState<number | null>(null);
  const [usageLimitPerUser, setUsageLimitPerUser] = useState<number | null>(1);
  const [endsAt, setEndsAt] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(
    () =>
      describeCoupon({
        type,
        value,
        minSubtotalVnd,
        maxDiscountVnd,
        usageLimitTotal,
        usageLimitPerUser,
        endsAt: endsAt || null
      }),
    [type, value, minSubtotalVnd, maxDiscountVnd, usageLimitTotal, usageLimitPerUser, endsAt]
  );

  const mutation = useMutation({
    mutationFn: () => {
      const input: CouponBuilderInput = {
        code,
        type,
        value: type === "free_shipping" ? 0 : value,
        minSubtotalVnd,
        maxDiscountVnd: type === "percentage" ? maxDiscountVnd : null,
        usageLimitTotal,
        usageLimitPerUser,
        startsAt: new Date().toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        isActive: true
      };
      return api.admin.createCoupon(input);
    },
    onSuccess: onDone,
    onError: (err) => setError(err instanceof ApiError ? err.message : "Không tạo được coupon")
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
          Mã
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SUMMER10" />
        </label>
        <label>
          Loại
          <select value={type} onChange={(e) => setType(e.target.value as CouponType)}>
            <option value="percentage">Giảm %</option>
            <option value="fixed_amount">Giảm tiền</option>
            <option value="free_shipping">Miễn phí ship</option>
          </select>
        </label>
        {type !== "free_shipping" ? (
          <label>
            {type === "percentage" ? "Giá trị (%)" : "Giá trị (₫)"}
            <input type="number" value={value} onChange={(e) => setValue(Number(e.target.value))} />
          </label>
        ) : null}
        {type === "percentage" ? (
          <label>
            Giảm tối đa (₫)
            <input
              type="number"
              value={maxDiscountVnd ?? ""}
              onChange={(e) => setMaxDiscountVnd(e.target.value ? Number(e.target.value) : null)}
              placeholder="Không giới hạn"
            />
          </label>
        ) : null}
        <label>
          Đơn tối thiểu (₫)
          <input type="number" value={minSubtotalVnd} onChange={(e) => setMinSubtotalVnd(Number(e.target.value))} />
        </label>
        <label>
          Tổng số lần
          <input
            type="number"
            value={usageLimitTotal ?? ""}
            onChange={(e) => setUsageLimitTotal(e.target.value ? Number(e.target.value) : null)}
            placeholder="Không giới hạn"
          />
        </label>
        <label>
          Mỗi khách
          <input
            type="number"
            value={usageLimitPerUser ?? ""}
            onChange={(e) => setUsageLimitPerUser(e.target.value ? Number(e.target.value) : null)}
          />
        </label>
        <label>
          Kết thúc
          <input type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
      </div>

      <div className="coupon-preview">
        <strong>Xem trước:</strong> {preview}
      </div>

      {error ? <p className="notice danger">{error}</p> : null}
      <div className="wizard-actions">
        <button type="submit" className="button" disabled={mutation.isPending || code.length < 3}>
          Tạo coupon
        </button>
      </div>
    </form>
  );
}
