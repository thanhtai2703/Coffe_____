"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { generateSku, slugify, type CreateProductInput } from "@rangxay/contracts";
import { api, ApiError } from "@/lib/api-client";

type OptionDraft = { name: string; values: string[] };
type MatrixRow = {
  key: string;
  labels: string[];
  optionValues: string[];
  enabled: boolean;
  sku: string;
  priceVnd: number;
  weightGram: number;
};

function cartesian(options: OptionDraft[]): Array<{ labels: string[]; optionValues: string[] }> {
  if (options.length === 0) return [];
  return options.reduce<Array<{ labels: string[]; optionValues: string[] }>>(
    (acc, option) => {
      const next: Array<{ labels: string[]; optionValues: string[] }> = [];
      for (const combo of acc) {
        for (const value of option.values) {
          next.push({
            labels: [...combo.labels, value],
            optionValues: [...combo.optionValues, `${option.name}:${value}`]
          });
        }
      }
      return next;
    },
    [{ labels: [], optionValues: [] }]
  );
}

export function ProductWizard() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [roastLevel, setRoastLevel] = useState("");
  const [tastingNotes, setTastingNotes] = useState("");
  const [productCode, setProductCode] = useState("");
  const [options, setOptions] = useState<OptionDraft[]>([{ name: "Khối lượng", values: ["250g", "500g"] }]);
  const [matrix, setMatrix] = useState<MatrixRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const combos = useMemo(() => cartesian(options.filter((o) => o.name && o.values.length)), [options]);

  function regenerateMatrix() {
    setMatrix(
      combos.map((combo) => {
        const existing = matrix.find((m) => m.key === combo.labels.join("|"));
        return (
          existing ?? {
            key: combo.labels.join("|"),
            labels: combo.labels,
            optionValues: combo.optionValues,
            enabled: true,
            sku: generateSku(productCode || slugify(name).slice(0, 3).toUpperCase() || "SKU", combo.labels),
            priceVnd: 0,
            weightGram: Number(combo.labels.join(" ").match(/(\d+)\s*g/i)?.[1] ?? 250)
          }
        );
      })
    );
  }

  function bulkPrice(price: number) {
    setMatrix((rows) => rows.map((row) => ({ ...row, priceVnd: price })));
  }

  const mutation = useMutation({
    mutationFn: () => {
      const enabled = matrix.filter((row) => row.enabled);
      const input: CreateProductInput = {
        name,
        slug: slug || undefined,
        description,
        roastLevel: roastLevel || undefined,
        tastingNotes: tastingNotes
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        status: "draft",
        options: options.filter((o) => o.name && o.values.length),
        variants: enabled.map((row) => ({
          sku: row.sku,
          priceVnd: row.priceVnd,
          weightGram: row.weightGram,
          optionValues: row.optionValues
        }))
      };
      return api.admin.createProduct(input);
    },
    onSuccess: () => router.push("/admin/products"),
    onError: (err) => setError(err instanceof ApiError ? err.message : "Không tạo được sản phẩm")
  });

  return (
    <div className="admin-page">
      <h1>Tạo sản phẩm</h1>

      <section className="admin-card">
        <h2>1. Thông tin cơ bản</h2>
        <div className="wizard-grid">
          <label>
            Tên
            <input value={name} onChange={(e) => { setName(e.target.value); if (!slug) setSlug(slugify(e.target.value)); }} />
          </label>
          <label>
            Slug
            <input value={slug} onChange={(e) => setSlug(e.target.value)} />
          </label>
          <label className="span-2">
            Mô tả
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </label>
          <label>
            Độ rang
            <input value={roastLevel} onChange={(e) => setRoastLevel(e.target.value)} placeholder="light / medium / dark" />
          </label>
          <label>
            Tasting notes (phẩy)
            <input value={tastingNotes} onChange={(e) => setTastingNotes(e.target.value)} placeholder="chocolate, caramel" />
          </label>
          <label>
            Mã SKU gốc
            <input value={productCode} onChange={(e) => setProductCode(e.target.value.toUpperCase())} placeholder="CD" />
          </label>
        </div>
      </section>

      <section className="admin-card">
        <h2>2. Option &amp; Variant</h2>
        {options.map((option, oi) => (
          <div className="option-row" key={oi}>
            <input
              value={option.name}
              placeholder="Tên option"
              onChange={(e) => {
                const next = [...options];
                next[oi] = { ...option, name: e.target.value };
                setOptions(next);
              }}
            />
            <input
              value={option.values.join(", ")}
              placeholder="Giá trị (phẩy)"
              onChange={(e) => {
                const next = [...options];
                next[oi] = { ...option, values: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) };
                setOptions(next);
              }}
            />
            <button type="button" className="link-button danger" onClick={() => setOptions(options.filter((_, i) => i !== oi))}>
              Xóa
            </button>
          </div>
        ))}
        <div className="option-actions">
          <button type="button" className="button secondary" onClick={() => setOptions([...options, { name: "", values: [] }])}>
            + Thêm option
          </button>
          <button type="button" className="button" onClick={regenerateMatrix}>
            Sinh {combos.length} tổ hợp
          </button>
        </div>

        {matrix.length > 0 ? (
          <>
            <div className="matrix-toolbar">
              <BulkPrice onApply={bulkPrice} />
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bán</th>
                    <th>Tổ hợp</th>
                    <th>SKU</th>
                    <th>Giá</th>
                    <th>Nặng (g)</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row, ri) => (
                    <tr key={row.key} className={row.enabled ? "" : "disabled-row"}>
                      <td>
                        <input
                          type="checkbox"
                          checked={row.enabled}
                          onChange={(e) => updateRow(ri, { enabled: e.target.checked })}
                        />
                      </td>
                      <td>{row.labels.join(" · ")}</td>
                      <td>
                        <input value={row.sku} onChange={(e) => updateRow(ri, { sku: e.target.value })} />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={row.priceVnd}
                          onChange={(e) => updateRow(ri, { priceVnd: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={row.weightGram}
                          onChange={(e) => updateRow(ri, { weightGram: Number(e.target.value) })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>

      {error ? <p className="notice danger">{error}</p> : null}
      <div className="wizard-actions">
        <button
          type="button"
          className="button"
          disabled={mutation.isPending || !name || matrix.filter((r) => r.enabled).length === 0}
          onClick={() => { setError(null); mutation.mutate(); }}
        >
          {mutation.isPending ? "Đang lưu..." : "Lưu (nháp)"}
        </button>
      </div>
    </div>
  );

  function updateRow(index: number, patch: Partial<MatrixRow>) {
    setMatrix((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
}

function BulkPrice({ onApply }: { onApply: (price: number) => void }) {
  const [value, setValue] = useState(0);
  return (
    <div className="bulk-price">
      <input type="number" value={value} onChange={(e) => setValue(Number(e.target.value))} placeholder="Giá" />
      <button type="button" className="button secondary" onClick={() => onApply(value)}>
        Điền giá hàng loạt
      </button>
    </div>
  );
}
