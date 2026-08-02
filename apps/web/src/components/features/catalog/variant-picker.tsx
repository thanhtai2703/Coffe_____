"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  availableValues,
  subscriptionUnitPrice,
  type ProductDetail,
  type VariantSummary
} from "@rangxay/contracts";
import { api } from "@/lib/api-client";
import { formatVnd, statusLabel } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/button";
import { SubscribeDialog } from "@/components/features/subscription/subscribe-dialog";

const SUB_DISCOUNT = 5;

export function VariantPicker({ product }: { product: ProductDetail }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedVariant = searchParams.get("variant");
  const fallbackVariant = product.variants[0];

  if (!fallbackVariant) {
    return <p className="muted">San pham nay chua co variant de ban.</p>;
  }

  const selectedVariant =
    product.variants.find((variant) => variant.id === requestedVariant) ?? fallbackVariant;

  const selected = useMemo(
    () =>
      Object.fromEntries(
        selectedVariant.optionValues.map((value) => [value.optionId, value.valueId])
      ),
    [selectedVariant]
  );
  const allowed = useMemo(() => availableValues(product.variants, selected), [product.variants, selected]);

  function selectValue(optionId: string, valueId: string) {
    const nextSelection = { ...selected, [optionId]: valueId };
    const nextVariant = findVariant(product.variants, nextSelection);
    if (!nextVariant) return;

    const next = new URLSearchParams(searchParams);
    next.set("variant", nextVariant.id);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const [mode, setMode] = useState<"once" | "subscribe">("once");
  const [subscribeOpen, setSubscribeOpen] = useState(false);

  const addMutation = useMutation({
    mutationFn: () => api.addCartItem({ variantId: selectedVariant.id, quantity: 1 }),
    onSuccess: (cart) => {
      queryClient.setQueryData(queryKeys.cart(), cart);
      window.dispatchEvent(new Event("cart:open"));
    }
  });

  const subPrice = subscriptionUnitPrice(selectedVariant.priceVnd, SUB_DISCOUNT);
  const isBuyable = selectedVariant.availability.status !== "sold_out";

  return (
    <div className="pdp-info">
      <div>
        <h1>{product.name}</h1>
        <p className="muted">{product.description}</p>
      </div>

      <div className="price">{formatVnd(selectedVariant.priceVnd)}</div>
      <div className={`status ${selectedVariant.availability.status}`}>
        {statusLabel(selectedVariant.availability.status)}
        {selectedVariant.availability.status === "low"
          ? ` · Chi con ${selectedVariant.availability.available}`
          : null}
      </div>

      {product.options.map((option) => (
        <div className="option-group" key={option.id}>
          <strong>{option.name}</strong>
          <div className="option-values">
            {option.values.map((value) => {
              const disabled = !(allowed[option.id]?.has(value.id) ?? false);
              return (
                <button
                  className="option-button"
                  key={value.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected[option.id] === value.id}
                  onClick={() => selectValue(option.id, value.id)}
                >
                  {value.value}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="meta-list">
        <div className="meta-row">
          <span className="muted">SKU</span>
          <strong>{selectedVariant.sku}</strong>
        </div>
        {selectedVariant.availability.batch ? (
          <>
            <div className="meta-row">
              <span className="muted">Ngay rang</span>
              <strong>{selectedVariant.availability.batch.roastDate}</strong>
            </div>
            <div className="meta-row">
              <span className="muted">Dung ngon truoc</span>
              <strong>{selectedVariant.availability.batch.bestBefore}</strong>
            </div>
          </>
        ) : null}
      </div>

      {!isBuyable ? (
        <Button type="button" variant="secondary">
          Thong bao khi co hang
        </Button>
      ) : (
        <>
          <fieldset className="purchase-mode">
            <label className={mode === "once" ? "active" : ""}>
              <input type="radio" name="mode" checked={mode === "once"} onChange={() => setMode("once")} />
              <span>Mua một lần</span>
              <strong>{formatVnd(selectedVariant.priceVnd)}</strong>
            </label>
            <label className={mode === "subscribe" ? "active" : ""}>
              <input type="radio" name="mode" checked={mode === "subscribe"} onChange={() => setMode("subscribe")} />
              <span>
                Đăng ký định kỳ <em>-{SUB_DISCOUNT}%</em>
              </span>
              <strong>{formatVnd(subPrice)}</strong>
            </label>
            {mode === "subscribe" ? (
              <ul className="purchase-benefits">
                <li>Giảm {SUB_DISCOUNT}% mọi đơn</li>
                <li>Luôn nhận cà phê mới rang</li>
                <li>Bỏ qua hoặc hủy bất cứ lúc nào</li>
              </ul>
            ) : null}
          </fieldset>

          {mode === "once" ? (
            <Button type="button" disabled={addMutation.isPending} onClick={() => addMutation.mutate()}>
              {addMutation.isPending ? "Dang them..." : "Them vao gio"}
            </Button>
          ) : (
            <Button type="button" onClick={() => setSubscribeOpen(true)}>
              Đăng ký định kỳ
            </Button>
          )}
        </>
      )}

      {subscribeOpen ? (
        <SubscribeDialog
          variantId={selectedVariant.id}
          productName={product.name}
          variantLabel={selectedVariant.sku}
          unitPriceVnd={subPrice}
          onClose={() => setSubscribeOpen(false)}
        />
      ) : null}
    </div>
  );
}

function findVariant(variants: VariantSummary[], selected: Record<string, string>) {
  return variants.find((variant) => {
    const optionValues = new Map(variant.optionValues.map((value) => [value.optionId, value.valueId]));
    return Object.entries(selected).every(([optionId, valueId]) => optionValues.get(optionId) === valueId);
  });
}
