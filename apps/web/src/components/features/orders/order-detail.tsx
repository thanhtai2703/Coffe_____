"use client";

import Image from "next/image";
import type { OrderResponse } from "@rangxay/contracts";
import { formatVnd } from "@/lib/format";

const STATUS_LABELS: Record<OrderResponse["status"], string> = {
  pending: "Cho xu ly",
  awaiting_payment: "Cho thanh toan",
  payment_failed: "Thanh toan that bai",
  paid: "Da thanh toan",
  processing: "Dang chuan bi",
  shipped: "Da gui hang",
  delivered: "Da giao",
  cancelled: "Da huy",
  expired: "Het han",
  refunded: "Da hoan tien",
  partially_refunded: "Hoan tien mot phan",
  needs_attention: "Can kiem tra"
};

export function OrderDetail({ order, showTimeline = true }: { order: OrderResponse; showTimeline?: boolean }) {
  return (
    <div className="order-detail">
      <header className="order-head">
        <div>
          <span className="muted">Ma don</span>
          <h2>{order.number}</h2>
        </div>
        <span className={`status-badge status-${order.status}`}>{STATUS_LABELS[order.status]}</span>
      </header>

      <div className="order-lines">
        {order.items.map((item) => (
          <article className="order-line" key={item.id}>
            {item.imageUrl ? (
              <Image src={item.imageUrl} alt="" width={72} height={72} sizes="72px" />
            ) : (
              <div className="image-fallback" />
            )}
            <div className="order-line-main">
              <strong>{item.productName}</strong>
              <span className="muted">{item.variantLabel}</span>
              {item.roastDate ? <span className="muted">Ngay rang: {item.roastDate}</span> : null}
            </div>
            <span>x{item.quantity}</span>
            <strong>{formatVnd(item.lineTotalVnd)}</strong>
          </article>
        ))}
      </div>

      <div className="order-totals">
        <div className="meta-row">
          <span>Tam tinh</span>
          <span>{formatVnd(order.subtotalVnd)}</span>
        </div>
        {order.discountVnd > 0 ? (
          <div className="meta-row">
            <span>Giam gia {order.couponCode ? `(${order.couponCode})` : ""}</span>
            <span>-{formatVnd(order.discountVnd)}</span>
          </div>
        ) : null}
        <div className="meta-row">
          <span>Van chuyen</span>
          <span>{order.shippingVnd === 0 ? "Mien phi" : formatVnd(order.shippingVnd)}</span>
        </div>
        <div className="meta-row total">
          <strong>Tong cong</strong>
          <strong>{formatVnd(order.totalVnd)}</strong>
        </div>
        {order.refundedVnd > 0 ? (
          <div className="meta-row">
            <span>Da hoan</span>
            <span>-{formatVnd(order.refundedVnd)}</span>
          </div>
        ) : null}
      </div>

      <div className="order-shipping">
        <h3>Giao den</h3>
        <p>
          {order.shipping.recipient} · {order.shipping.phone}
        </p>
        <p className="muted">
          {order.shipping.line1}, {order.shipping.ward}, {order.shipping.district}, {order.shipping.province}
        </p>
      </div>

      {showTimeline && order.events?.length ? (
        <div className="order-timeline">
          <h3>Lich su</h3>
          <ol>
            {order.events.map((event) => (
              <li key={event.id}>
                <span className="muted">{new Date(event.createdAt).toLocaleString("vi-VN")}</span>
                <span>{event.type}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
