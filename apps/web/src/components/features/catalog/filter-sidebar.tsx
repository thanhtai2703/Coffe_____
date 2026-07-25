"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import type { ProductFacets, ProductFilters } from "@rangxay/contracts";

export function FilterSidebar({
  facets,
  current
}: {
  facets: ProductFacets;
  current: ProductFilters;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  function toggle(name: "roast_level" | "process", value: string) {
    const next = new URLSearchParams(searchParams);
    const values = new Set((next.get(name) ?? "").split(",").filter(Boolean));
    if (values.has(value)) values.delete(value);
    else values.add(value);
    if (values.size === 0) next.delete(name);
    else next.set(name, [...values].join(","));
    next.delete("cursor");
    startTransition(() => router.push(`${pathname}?${next.toString()}`));
  }

  function setSort(value: string) {
    const next = new URLSearchParams(searchParams);
    next.set("sort", value);
    next.delete("cursor");
    startTransition(() => router.push(`${pathname}?${next.toString()}`));
  }

  return (
    <aside className="filter-panel" aria-busy={pending}>
      <div className="filter-group">
        <strong>Roast level</strong>
        {facets.roastLevel.map((facet) => (
          <label className="check-row" key={facet.value}>
            <span>{facet.value.replace("_", " ")}</span>
            <input
              type="checkbox"
              checked={current.roastLevel.includes(facet.value)}
              onChange={() => toggle("roast_level", facet.value)}
            />
          </label>
        ))}
      </div>
      <div className="filter-group">
        <strong>Process</strong>
        {facets.process.map((facet) => (
          <label className="check-row" key={facet.value}>
            <span>{facet.value}</span>
            <input
              type="checkbox"
              checked={current.process.includes(facet.value)}
              onChange={() => toggle("process", facet.value)}
            />
          </label>
        ))}
      </div>
      <div className="filter-group">
        <strong>Sort</strong>
        <select className="select" value={current.sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Newest</option>
          <option value="price_asc">Price low to high</option>
          <option value="price_desc">Price high to low</option>
        </select>
      </div>
    </aside>
  );
}
