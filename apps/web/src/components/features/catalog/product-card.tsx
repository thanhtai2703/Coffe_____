import Image from "next/image";
import Link from "next/link";
import type { ProductCard as ProductCardType } from "@rangxay/contracts";
import { formatVnd, statusLabel } from "@/lib/format";

export function ProductCard({ product }: { product: ProductCardType }) {
  return (
    <Link className="product-card" href={`/products/${product.slug}`}>
      {product.image ? (
        <Image
          src={product.image.url}
          alt={product.image.alt}
          width={product.image.width}
          height={product.image.height}
          sizes="(max-width: 760px) 100vw, 25vw"
        />
      ) : null}
      <div className="product-card-body">
        <div>
          <h3>{product.name}</h3>
          <div className={`status ${product.stockStatus}`}>{statusLabel(product.stockStatus)}</div>
        </div>
        <div className="muted">{product.origin}</div>
        <div className="tags">
          {product.tastingNotes.slice(0, 3).map((note) => (
            <span className="tag" key={note}>
              {note}
            </span>
          ))}
        </div>
        <div className="price">Tu {formatVnd(product.priceFromVnd)}</div>
      </div>
    </Link>
  );
}
