import type { Metadata } from "next";
import { parseProductFilters } from "@rangxay/contracts";
import { FilterSidebar } from "@/components/features/catalog/filter-sidebar";
import { ProductGrid } from "@/components/features/catalog/product-grid";
import { api } from "@/lib/api-client";

export const revalidate = 300;

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const collection = await api.getCollection(slug, { pageSize: 1 });
  return {
    title: collection.name,
    description: collection.description,
    alternates: { canonical: `/collections/${slug}` },
    robots: {
      index: slug === "all"
    }
  };
}

export default async function CollectionPage({
  params,
  searchParams
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  const filters = parseProductFilters(raw);
  const collection = await api.getCollection(slug, filters);
  const nextHref = collection.products.pageInfo.nextCursor
    ? `/collections/${slug}?${new URLSearchParams({
        ...flatten(raw),
        cursor: collection.products.pageInfo.nextCursor
      }).toString()}`
    : undefined;

  return (
    <section className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h1 className="page-title">{collection.name}</h1>
            <p className="muted">{collection.description}</p>
          </div>
        </div>
        <div className="catalog-layout">
          <FilterSidebar facets={collection.products.facets} current={filters} />
          <div>
            <ProductGrid data={collection.products} nextHref={nextHref} />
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
