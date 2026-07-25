import { parseProductFilters } from "@rangxay/contracts";
import { FilterSidebar } from "@/components/features/catalog/filter-sidebar";
import { ProductGrid } from "@/components/features/catalog/product-grid";
import { api } from "@/lib/api-client";

export const revalidate = 300;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const filters = parseProductFilters(raw);
  const data = await api.getProducts(filters);
  const nextHref = data.pageInfo.nextCursor
    ? `/products?${new URLSearchParams({ ...flatten(raw), cursor: data.pageInfo.nextCursor }).toString()}`
    : undefined;

  return (
    <section className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h1 className="page-title">Tat ca san pham</h1>
            <p className="muted">Filter nam trong URL de refresh va share link van giu dung ket qua.</p>
          </div>
        </div>
        <div className="catalog-layout">
          <FilterSidebar facets={data.facets} current={filters} />
          <div>
            <ProductGrid data={data} nextHref={nextHref} />
          </div>
        </div>
      </div>
    </section>
  );
}

function flatten(input: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(
    Object.entries(input).flatMap(([key, value]) => {
      if (value === undefined) return [];
      return [[key, Array.isArray(value) ? value.join(",") : value]];
    })
  );
}
