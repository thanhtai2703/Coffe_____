"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api-client";
import type { AdminOrderDetail } from "@/lib/admin-types";
import { useAuth } from "@/components/features/auth/auth-provider";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

export function AdminOrderDetailClient({ number }: { number: string }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canRefund = user?.role === "owner";

  const { data: order, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.order(number),
    queryFn: () => api.admin.orderDetail(number)
  });

  const [feedback, setFeedback] = useState<string | null>(null);
  const invalidate = (next: AdminOrderDetail) => queryClient.setQueryData(queryKeys.admin.order(number), next);

  const noteMutation = useMutation({
    mutationFn: (body: string) => api.admin.addNote(number, { body, isInternal: true }),
    onSuccess: invalidate
  });
  const cancelMutation = useMutation({
    mutationFn: () => api.admin.cancelOrder(number),
    onSuccess: invalidate,
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Không hủy được")
  });

  if (isLoading) return <div className="table-state">Đang tải...</div>;
  if (error || !order) return <div className="table-state danger">Không tìm thấy đơn.</div>;

  return (
    <div className="admin-page admin-order-detail">
      <div className="admin-breadcrumb">
        <Link href="/admin/orders">← Đơn hàng</Link>
      </div>
      <div className="admin-order-grid">
        <div className="admin-order-main">
          <header className="order-head">
            <h1>{order.number}</h1>
            <span className={`status-badge status-${order.status}`}>{order.status}</span>
          </header>

          <section className="admin-card">
            <h2>Sản phẩm</h2>
            {order.items.map((item) => (
              <div className="admin-order-line" key={item.id}>
                <div>
                  <strong>{item.productName}</strong> · {item.variantLabel}
                  {item.roastDate ? <span className="muted"> · rang {item.roastDate}</span> : null}
                  {item.refundedQty > 0 ? <span className="notice"> ↩ Đã hoàn {item.refundedQty}</span> : null}
                </div>
                <span>
                  {formatVnd(item.unitPriceVnd)} × {item.quantity} = {formatVnd(item.lineTotalVnd)}
                </span>
              </div>
            ))}
            <div className="order-totals">
              <div className="meta-row">
                <span>Tạm tính</span>
                <span>{formatVnd(order.subtotalVnd)}</span>
              </div>
              {order.discountVnd > 0 ? (
                <div className="meta-row">
                  <span>Giảm {order.couponCode ? `(${order.couponCode})` : ""}</span>
                  <span>-{formatVnd(order.discountVnd)}</span>
                </div>
              ) : null}
              <div className="meta-row">
                <span>Vận chuyển</span>
                <span>{formatVnd(order.shippingVnd)}</span>
              </div>
              <div className="meta-row total">
                <strong>Tổng</strong>
                <strong>{formatVnd(order.totalVnd)}</strong>
              </div>
              {order.refundedVnd > 0 ? (
                <div className="meta-row">
                  <span>Đã hoàn</span>
                  <span>-{formatVnd(order.refundedVnd)}</span>
                </div>
              ) : null}
            </div>
          </section>

          <RefundPanel order={order} canRefund={canRefund} onDone={invalidate} />

          <section className="admin-card">
            <h2>Timeline</h2>
            <Timeline order={order} />
          </section>

          <section className="admin-card">
            <h2>Ghi chú nội bộ</h2>
            <NoteForm onSubmit={(body) => noteMutation.mutate(body)} pending={noteMutation.isPending} />
          </section>
        </div>

        <aside className="admin-order-side">
          <section className="admin-card">
            <h3>Khách hàng</h3>
            <p>{order.email}</p>
            <p className="muted">{order.phone}</p>
          </section>
          <section className="admin-card">
            <h3>Giao hàng</h3>
            <p>
              {order.shipping.recipient} · {order.shipping.phone}
            </p>
            <p className="muted">
              {order.shipping.line1}, {order.shipping.ward}, {order.shipping.district}, {order.shipping.province}
            </p>
          </section>
          <FulfillPanel order={order} onDone={invalidate} />
          <section className="admin-card">
            <button
              type="button"
              className="button danger"
              disabled={cancelMutation.isPending || ["cancelled", "refunded", "delivered"].includes(order.status)}
              onClick={() => cancelMutation.mutate()}
            >
              Hủy đơn
            </button>
            {feedback ? <p className="notice danger">{feedback}</p> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Timeline({ order }: { order: AdminOrderDetail }) {
  const events = [
    ...(order.events ?? []).map((e) => ({ at: e.createdAt, label: e.type, who: e.actorType })),
    ...order.notes.map((n) => ({ at: n.createdAt, label: `Ghi chú: ${n.body}`, who: n.authorEmail }))
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <ol className="admin-timeline">
      {events.map((event, i) => (
        <li key={i}>
          <span className="muted">{new Date(event.at).toLocaleString("vi-VN")}</span>
          <span>{event.label}</span>
          <span className="muted">{event.who}</span>
        </li>
      ))}
    </ol>
  );
}

function NoteForm({ onSubmit, pending }: { onSubmit: (body: string) => void; pending: boolean }) {
  const [body, setBody] = useState("");
  return (
    <form
      className="note-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim()) {
          onSubmit(body.trim());
          setBody("");
        }
      }}
    >
      <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ghi chú cho đơn này..." rows={2} />
      <button type="submit" className="button secondary" disabled={pending || !body.trim()}>
        Thêm ghi chú
      </button>
    </form>
  );
}

function FulfillPanel({ order, onDone }: { order: AdminOrderDetail; onDone: (next: AdminOrderDetail) => void }) {
  const [carrier, setCarrier] = useState<"ghn" | "vtp" | "self_delivery">("ghn");
  const [trackingCode, setTrackingCode] = useState("");
  const mutation = useMutation({
    mutationFn: () =>
      api.admin.fulfill(order.number, {
        carrier,
        trackingCode: trackingCode.trim() || undefined,
        items: order.items.map((item) => ({ orderItemId: item.id, quantity: item.quantity }))
      }),
    onSuccess: onDone
  });

  const canFulfill = order.status === "paid" || order.status === "processing";

  return (
    <section className="admin-card">
      <h3>Tạo phiếu gửi</h3>
      {order.fulfillments.length > 0 ? (
        <ul className="fulfillment-list">
          {order.fulfillments.map((f) => (
            <li key={f.id}>
              {f.carrier} · {f.trackingCode ?? "—"} · {f.status}
            </li>
          ))}
        </ul>
      ) : null}
      {canFulfill ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <select value={carrier} onChange={(e) => setCarrier(e.target.value as typeof carrier)}>
            <option value="ghn">GHN</option>
            <option value="vtp">Viettel Post</option>
            <option value="self_delivery">Tự giao</option>
          </select>
          <input placeholder="Mã vận đơn" value={trackingCode} onChange={(e) => setTrackingCode(e.target.value)} />
          <button type="submit" className="button" disabled={mutation.isPending}>
            Đánh dấu đã gửi
          </button>
        </form>
      ) : (
        <p className="muted">Đơn chưa ở trạng thái có thể gửi.</p>
      )}
    </section>
  );
}

function RefundPanel({
  order,
  canRefund,
  onDone
}: {
  order: AdminOrderDetail;
  canRefund: boolean;
  onDone: (next: AdminOrderDetail) => void;
}) {
  const [open, setOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [refundShipping, setRefundShipping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      api.admin.refund(order.number, {
        items: order.items.map((item) => ({ orderItemId: item.id, quantity: quantities[item.id] ?? 0 })),
        refundShipping,
        reason: reason.trim(),
        restock
      }),
    onSuccess: (next) => {
      onDone(next);
      setOpen(false);
      setQuantities({});
      setReason("");
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : "Hoàn tiền thất bại")
  });

  if (!canRefund) return null;
  const refundable = order.status === "paid" || order.status === "processing" || order.status === "shipped" || order.status === "delivered" || order.status === "partially_refunded";
  if (!refundable) return null;

  return (
    <section className="admin-card">
      <div className="card-head-row">
        <h2>Hoàn tiền</h2>
        <button type="button" className="button secondary" onClick={() => setOpen((v) => !v)}>
          {open ? "Đóng" : "Hoàn một phần"}
        </button>
      </div>
      {open ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            mutation.mutate();
          }}
        >
          {order.items.map((item) => {
            const max = item.quantity - item.refundedQty;
            return (
              <div className="refund-line" key={item.id}>
                <span>
                  {item.productName} · {item.variantLabel} (còn {max})
                </span>
                <input
                  type="number"
                  min={0}
                  max={max}
                  value={quantities[item.id] ?? 0}
                  onChange={(e) =>
                    setQuantities({ ...quantities, [item.id]: Math.min(max, Math.max(0, Number(e.target.value))) })
                  }
                />
              </div>
            );
          })}
          <label className="checkbox">
            <input type="checkbox" checked={refundShipping} onChange={(e) => setRefundShipping(e.target.checked)} />
            Hoàn cả phí vận chuyển ({formatVnd(order.shippingVnd)})
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            Trả hàng về tồn kho (restock)
          </label>
          <input placeholder="Lý do hoàn tiền" value={reason} onChange={(e) => setReason(e.target.value)} required />
          {error ? <p className="notice danger">{error}</p> : null}
          <button type="submit" className="button danger" disabled={mutation.isPending || !reason.trim()}>
            Xác nhận hoàn tiền
          </button>
        </form>
      ) : null}
    </section>
  );
}
