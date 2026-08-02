"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SubscriptionResponse } from "@rangxay/contracts";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

const STATUS_LABEL: Record<string, string> = {
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  past_due: "Quá hạn thanh toán",
  cancelled: "Đã hủy",
  expired: "Hết hạn"
};

export function SubscriptionDetailClient({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const { data: sub, isLoading, error } = useQuery({
    queryKey: queryKeys.subscription(id),
    queryFn: () => api.getSubscription(id)
  });

  const set = (next: SubscriptionResponse) => queryClient.setQueryData(queryKeys.subscription(id), next);

  const skip = useMutation({ mutationFn: () => api.skipSubscription(id), onSuccess: set });
  const pause = useMutation({ mutationFn: () => api.pauseSubscription(id), onSuccess: set });
  const resume = useMutation({ mutationFn: () => api.resumeSubscription(id), onSuccess: set });
  const cancel = useMutation({
    mutationFn: () => api.cancelSubscription(id, { reason: cancelReason || undefined }),
    onSuccess: (next) => {
      set(next);
      setShowCancel(false);
    }
  });

  if (isLoading) return <p className="muted">Đang tải...</p>;
  if (error || !sub) return <p className="notice danger">Không tìm thấy đăng ký.</p>;

  const active = sub.status === "active";
  const paused = sub.status === "paused";
  const cancelled = sub.status === "cancelled";

  return (
    <div className="order-detail">
      <div className="admin-breadcrumb">
        <Link href="/account/subscriptions">← Đăng ký của tôi</Link>
      </div>
      <header className="order-head">
        <h1>Đăng ký #{sub.id.slice(0, 12)}</h1>
        <span className={`status-badge status-${sub.status}`}>{STATUS_LABEL[sub.status] ?? sub.status}</span>
      </header>

      <div className="order-totals">
        {sub.items.map((item) => (
          <div className="meta-row" key={item.id}>
            <span>
              {item.productName} · {item.variantLabel} × {item.quantity}
            </span>
            <strong>{formatVnd(item.unitPriceVnd * item.quantity)}</strong>
          </div>
        ))}
        <div className="meta-row">
          <span>Tần suất</span>
          <span>{sub.intervalUnit === "month" ? "Mỗi tháng" : "Mỗi tuần"}</span>
        </div>
        <div className="meta-row">
          <span>Kỳ tới</span>
          <span>
            {new Date(sub.nextBillingAt).toLocaleDateString("vi-VN")} · {formatVnd(sub.estimatedTotalVnd)}
          </span>
        </div>
        {sub.failedAttempts > 0 ? (
          <div className="meta-row">
            <span className="notice danger">Thanh toán thất bại {sub.failedAttempts} lần</span>
          </div>
        ) : null}
      </div>

      {sub.status === "past_due" ? (
        <div className="notice danger">
          Thanh toán kỳ gần nhất thất bại. Cập nhật thẻ để thử lại ngay.
          <button
            type="button"
            className="button"
            onClick={() => api.getSubscription(id).then(set)}
          >
            Đã cập nhật thẻ, thử lại
          </button>
        </div>
      ) : null}

      {!cancelled ? (
        <div className="confirmation-actions">
          {active ? (
            <>
              <button type="button" className="button secondary" onClick={() => skip.mutate()} disabled={skip.isPending}>
                Bỏ qua kỳ tới
              </button>
              <button type="button" className="button secondary" onClick={() => pause.mutate()} disabled={pause.isPending}>
                Tạm dừng
              </button>
            </>
          ) : null}
          {paused ? (
            <button type="button" className="button" onClick={() => resume.mutate()} disabled={resume.isPending}>
              Tiếp tục
            </button>
          ) : null}
          <button type="button" className="button danger" onClick={() => setShowCancel(true)}>
            Hủy đăng ký
          </button>
        </div>
      ) : null}

      {showCancel ? (
        <div className="admin-card">
          <p>Bạn có muốn tạm dừng 1 tháng thay vì hủy?</p>
          <div className="confirmation-actions">
            <button type="button" className="button secondary" onClick={() => { pause.mutate(); setShowCancel(false); }}>
              Tạm dừng thay vì hủy
            </button>
          </div>
          <label>
            Lý do hủy (tùy chọn)
            <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </label>
          <div className="confirmation-actions">
            <button type="button" className="button secondary" onClick={() => setShowCancel(false)}>
              Giữ đăng ký
            </button>
            <button type="button" className="button danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
              Xác nhận hủy
            </button>
          </div>
        </div>
      ) : null}

      <div className="order-timeline">
        <h3>Lịch sử kỳ</h3>
        <ol>
          {sub.cycles.length === 0 ? <li className="muted">Chưa có kỳ nào.</li> : null}
          {sub.cycles.map((cycle) => (
            <li key={cycle.cycleNumber}>
              <span className="muted">{new Date(cycle.scheduledAt).toLocaleDateString("vi-VN")}</span>
              <span>
                Kỳ {cycle.cycleNumber} — {cycle.status}
                {cycle.orderNumber ? ` · ${cycle.orderNumber}` : ""}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
