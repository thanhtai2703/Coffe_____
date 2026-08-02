"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { OrderResponse } from "@rangxay/contracts";
import { api, ApiError } from "@/lib/api-client";
import { OrderDetail } from "./order-detail";

export function OrderLookupClient() {
  const [email, setEmail] = useState("");
  const [number, setNumber] = useState("");
  const [order, setOrder] = useState<OrderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => api.lookupOrder({ email, number }),
    onSuccess: (result) => {
      setOrder(result);
      setError(null);
    },
    onError: (err) => {
      setOrder(null);
      setError(
        err instanceof ApiError && err.code === "NOT_FOUND"
          ? "Khong tim thay don khop voi email va ma don."
          : "Co loi xay ra. Thu lai sau."
      );
    }
  });

  return (
    <div className="lookup">
      <form
        className="checkout-form"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <p className="muted">Nhap email va ma don (vd: RX-2026-000123) de tra cuu.</p>
        <label>
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Ma don
          <input required value={number} onChange={(e) => setNumber(e.target.value)} />
        </label>
        {error ? <p className="notice danger">{error}</p> : null}
        <button className="button" type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Dang tra cuu..." : "Tra cuu"}
        </button>
      </form>
      {order ? <OrderDetail order={order} /> : null}
    </div>
  );
}
