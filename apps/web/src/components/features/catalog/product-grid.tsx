import Link from "next/link";
import type { ProductListResponse } from "@rangxay/contracts";
import { ProductCard } from "./product-card";

export function ProductGrid({
  data,
  nextHref
}: {
  data: ProductListResponse;
  nextHref?: string | undefined;
}) {
  if (data.items.length === 0) {
    return <p className="muted">Chua co san pham nao phu hop.</p>;
  }

  return (
    <>
      <div className="grid">
        {data.items.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
      {data.pageInfo.hasNextPage && nextHref ? (
        <div className="load-more">
          <Link className="button secondary" href={nextHref}>
            Xem tiep
          </Link>
        </div>
      ) : null}
    </>
  );
}
