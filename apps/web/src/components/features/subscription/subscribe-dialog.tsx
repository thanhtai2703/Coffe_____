"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { createSubscriptionSchema, type CreateSubscriptionInput } from "@rangxay/contracts";
import { api, ApiError } from "@/lib/api-client";
import { useAuth } from "@/components/features/auth/auth-provider";
import { formatVnd } from "@/lib/format";

export function SubscribeDialog({
  variantId,
  productName,
  variantLabel,
  unitPriceVnd,
  onClose
}: {
  variantId: string;
  productName: string;
  variantLabel: string;
  unitPriceVnd: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [intervalUnit, setIntervalUnit] = useState<"week" | "month">("month");
  const [email, setEmail] = useState(user?.email ?? "");
  const [shipping, setShipping] = useState({
    recipient: user?.name ?? "",
    phone: "",
    line1: "",
    ward: "",
    district: "",
    province: ""
  });
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      const input: CreateSubscriptionInput = {
        items: [{ variantId, quantity: 1 }],
        intervalUnit,
        intervalCount: 1,
        anchorDay: intervalUnit === "month" ? Math.min(new Date().getDate(), 28) : null,
        shipping,
        email
      };
      const parsed = createSubscriptionSchema.safeParse(input);
      if (!parsed.success) return Promise.reject(new Error("invalid"));
      return api.createSubscription(parsed.data);
    },
    onSuccess: (sub) => {
      onClose();
      router.push(`/account/subscriptions/${sub.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "UNAUTHENTICATED") {
        setError("Bạn cần đăng nhập để đăng ký định kỳ.");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Không tạo được đăng ký. Kiểm tra thông tin.");
    }
  });

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="dialog subscribe-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>Đăng ký định kỳ</h2>
        <p className="muted">
          {productName} · {variantLabel} — {formatVnd(unitPriceVnd)}/kỳ
        </p>

        {!user ? (
          <p className="notice danger">Vui lòng đăng nhập trước khi đăng ký.</p>
        ) : (
          <form
            className="checkout-form"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              mutation.mutate();
            }}
          >
            <label>
              Tần suất
              <select value={intervalUnit} onChange={(e) => setIntervalUnit(e.target.value as "week" | "month")}>
                <option value="month">Mỗi tháng</option>
                <option value="week">Mỗi tuần</option>
              </select>
            </label>
            <label>
              Email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Người nhận
              <input required value={shipping.recipient} onChange={(e) => setShipping({ ...shipping, recipient: e.target.value })} />
            </label>
            <label>
              SĐT
              <input required value={shipping.phone} onChange={(e) => setShipping({ ...shipping, phone: e.target.value })} />
            </label>
            <label>
              Địa chỉ
              <input required value={shipping.line1} onChange={(e) => setShipping({ ...shipping, line1: e.target.value })} />
            </label>
            <div className="field-row">
              <label>
                Phường/Xã
                <input required value={shipping.ward} onChange={(e) => setShipping({ ...shipping, ward: e.target.value })} />
              </label>
              <label>
                Quận/Huyện
                <input required value={shipping.district} onChange={(e) => setShipping({ ...shipping, district: e.target.value })} />
              </label>
              <label>
                Tỉnh/TP
                <input required value={shipping.province} onChange={(e) => setShipping({ ...shipping, province: e.target.value })} />
              </label>
            </div>

            {error ? <p className="notice danger">{error}</p> : null}
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={onClose}>
                Đóng
              </button>
              <button type="submit" className="button" disabled={mutation.isPending}>
                {mutation.isPending ? "Đang xử lý..." : "Xác nhận đăng ký"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
