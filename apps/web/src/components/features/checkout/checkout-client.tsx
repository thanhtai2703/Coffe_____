"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  createOrderSchema,
  type CreateOrderResponse,
  type ShippingAddressInput
} from "@rangxay/contracts";
import { api, ApiError } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

type Step = "information" | "payment";

const emptyShipping: ShippingAddressInput = {
  recipient: "",
  phone: "",
  line1: "",
  ward: "",
  district: "",
  province: ""
};

export function CheckoutClient() {
  const router = useRouter();
  const { data: cart, isLoading } = useQuery({ queryKey: queryKeys.cart(), queryFn: api.getCart });

  const [step, setStep] = useState<Step>("information");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [shipping, setShipping] = useState<ShippingAddressInput>(emptyShipping);
  const [couponCode, setCouponCode] = useState("");
  const [order, setOrder] = useState<CreateOrderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [priceChanges, setPriceChanges] = useState<Array<{ productName: string; from: number; to: number }> | null>(
    null
  );

  // Idempotency key generated once per mount so a double click makes one order.
  const idempotencyKey = useRef(cryptoRandom());

  // Warn before leaving mid-checkout.
  useEffect(() => {
    if (step !== "payment" || !order) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [step, order]);

  async function placeOrder(confirmPrice: boolean) {
    setError(null);
    setSubmitting(true);
    try {
      const parsed = createOrderSchema.safeParse({
        email,
        phone,
        shipping,
        couponCode: couponCode.trim() || undefined,
        confirmPrice
      });
      if (!parsed.success) {
        setError("Vui long dien day du thong tin giao hang.");
        return;
      }
      const result = await api.createOrder(parsed.data, idempotencyKey.current);
      setOrder(result);
      setStep("payment");
      setPriceChanges(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === "PRICE_CHANGED") {
        const details = err.details as { priceChanges?: Array<{ productName: string; from: number; to: number }> };
        setPriceChanges(details.priceChanges ?? []);
        return;
      }
      if (err instanceof ApiError && err.code === "INSUFFICIENT_STOCK") {
        setError("Mot san pham vua het hang. Vui long kiem tra lai gio hang.");
        return;
      }
      if (err instanceof ApiError && err.code === "COUPON_INVALID") {
        setError("Ma giam gia khong hop le cho don nay.");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Khong the tao don. Thu lai sau.");
    } finally {
      setSubmitting(false);
    }
  }

  async function pay() {
    if (!order) return;
    setPaying(true);
    setError(null);
    try {
      // Drives the payment through the real webhook path (simulated provider).
      await api.simulatePayment({
        orderId: order.order.id,
        paymentRef: order.payment.clientSecret.split("_secret_")[0] ?? order.payment.clientSecret,
        type: "payment_intent.succeeded",
        amountVnd: order.payment.amountVnd
      });
      router.push(`/orders/${order.order.number}/confirmation`);
    } catch {
      setError("Thanh toan that bai. Vui long thu lai.");
    } finally {
      setPaying(false);
    }
  }

  if (isLoading) return <p className="muted">Dang tai...</p>;
  if (!cart?.items.length && !order) {
    return (
      <div className="empty-state">
        <h1>Gio hang dang trong</h1>
        <Link className="button" href="/products">
          Chon ca phe
        </Link>
      </div>
    );
  }

  return (
    <div className="checkout-layout">
      <div className="checkout-main">
        {step === "information" ? (
          <form
            className="checkout-form"
            onSubmit={(e) => {
              e.preventDefault();
              placeOrder(false);
            }}
          >
            <h2>Thong tin giao hang</h2>
            <label>
              Email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              So dien thoai
              <input required value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label>
              Nguoi nhan
              <input
                required
                value={shipping.recipient}
                onChange={(e) => setShipping({ ...shipping, recipient: e.target.value })}
              />
            </label>
            <label>
              SDT nguoi nhan
              <input
                required
                value={shipping.phone}
                onChange={(e) => setShipping({ ...shipping, phone: e.target.value })}
              />
            </label>
            <label>
              Dia chi
              <input
                required
                value={shipping.line1}
                onChange={(e) => setShipping({ ...shipping, line1: e.target.value })}
              />
            </label>
            <div className="field-row">
              <label>
                Phuong/Xa
                <input
                  required
                  value={shipping.ward}
                  onChange={(e) => setShipping({ ...shipping, ward: e.target.value })}
                />
              </label>
              <label>
                Quan/Huyen
                <input
                  required
                  value={shipping.district}
                  onChange={(e) => setShipping({ ...shipping, district: e.target.value })}
                />
              </label>
              <label>
                Tinh/TP
                <input
                  required
                  value={shipping.province}
                  onChange={(e) => setShipping({ ...shipping, province: e.target.value })}
                />
              </label>
            </div>
            <label>
              Ma giam gia (tuy chon)
              <input value={couponCode} onChange={(e) => setCouponCode(e.target.value)} />
            </label>

            {priceChanges ? (
              <div className="notice danger">
                <p>Gia mot so san pham da thay doi:</p>
                <ul>
                  {priceChanges.map((change) => (
                    <li key={change.productName}>
                      {change.productName}: {formatVnd(change.from)} to {formatVnd(change.to)}
                    </li>
                  ))}
                </ul>
                <button type="button" className="button" onClick={() => placeOrder(true)} disabled={submitting}>
                  Dong y gia moi va tiep tuc
                </button>
              </div>
            ) : null}

            {error ? <p className="notice danger">{error}</p> : null}

            <button className="button" type="submit" disabled={submitting}>
              {submitting ? "Dang tao don..." : "Tiep tuc thanh toan"}
            </button>
          </form>
        ) : (
          <PaymentStep order={order!} paying={paying} error={error} onPay={pay} />
        )}
      </div>

      <aside className="checkout-summary">
        <h2>Don hang</h2>
        {order ? (
          <>
            {order.order.items.map((item) => (
              <div className="meta-row" key={item.id}>
                <span>
                  {item.productName} x{item.quantity}
                </span>
                <strong>{formatVnd(item.lineTotalVnd)}</strong>
              </div>
            ))}
            <hr />
            <div className="meta-row">
              <span>Tam tinh</span>
              <span>{formatVnd(order.order.subtotalVnd)}</span>
            </div>
            {order.order.discountVnd > 0 ? (
              <div className="meta-row">
                <span>Giam gia</span>
                <span>-{formatVnd(order.order.discountVnd)}</span>
              </div>
            ) : null}
            <div className="meta-row">
              <span>Van chuyen</span>
              <span>{order.order.shippingVnd === 0 ? "Mien phi" : formatVnd(order.order.shippingVnd)}</span>
            </div>
            <div className="meta-row total">
              <strong>Tong cong</strong>
              <strong>{formatVnd(order.order.totalVnd)}</strong>
            </div>
          </>
        ) : (
          <>
            {cart?.items.map((item) => (
              <div className="meta-row" key={item.id}>
                <span>
                  {item.productName} x{item.quantity}
                </span>
                <strong>{formatVnd(item.unitPriceVnd * item.quantity)}</strong>
              </div>
            ))}
            <div className="meta-row total">
              <strong>Tam tinh</strong>
              <strong>{formatVnd(cart?.subtotalVnd ?? 0)}</strong>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

function PaymentStep({
  order,
  paying,
  error,
  onPay
}: {
  order: CreateOrderResponse;
  paying: boolean;
  error: string | null;
  onPay: () => void;
}) {
  return (
    <div className="checkout-form">
      <h2>Thanh toan</h2>
      <ReservationCountdown expiresAt={order.order.reserveExpiresAt} />
      <p className="muted">
        Don hang <strong>{order.order.number}</strong> dang cho thanh toan. Su dung the test de hoan tat.
      </p>
      <div className="notice">
        Moi truong demo: bam &quot;Thanh toan&quot; se gui webhook da ky nhu Stripe that.
      </div>
      {error ? <p className="notice danger">{error}</p> : null}
      <button className="button" type="button" onClick={onPay} disabled={paying}>
        {paying ? "Dang xu ly..." : `Thanh toan ${formatVnd(order.payment.amountVnd)}`}
      </button>
    </div>
  );
}

function ReservationCountdown({ expiresAt }: { expiresAt: string | null }) {
  const target = useMemo(() => (expiresAt ? new Date(expiresAt).getTime() : null), [expiresAt]);
  const [remaining, setRemaining] = useState(() => (target ? target - Date.now() : 0));

  useEffect(() => {
    if (!target) return;
    const timer = setInterval(() => setRemaining(target - Date.now()), 1000);
    return () => clearInterval(timer);
  }, [target]);

  if (!target) return null;
  if (remaining <= 0) {
    return <p className="notice danger">Het thoi gian giu hang. Vui long tao lai don.</p>;
  }
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  return (
    <p className="notice">
      Giu hang cho ban trong {minutes}:{String(seconds).padStart(2, "0")}
    </p>
  );
}

function cryptoRandom() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `key_${Math.random().toString(36).slice(2)}${Date.now()}`;
}
