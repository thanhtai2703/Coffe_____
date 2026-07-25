import type { Metadata } from "next";
import Image from "next/image";
import { api } from "@/lib/api-client";
import { ProductGrid } from "@/components/features/catalog/product-grid";
import { VariantPicker } from "@/components/features/catalog/variant-picker";

export const revalidate = 300;

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const product = await api.getProduct(slug);
  return {
    title: product.seoTitle ?? product.name,
    description: product.seoDescription ?? product.description.slice(0, 155),
    openGraph: {
      type: "website",
      images: product.images[0] ? [{ url: product.images[0].url }] : []
    },
    alternates: { canonical: `/products/${product.slug}` }
  };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const product = await api.getProduct(slug);
  const hero = product.images[0];

  return (
    <>
      <section className="section">
        <div className="container product-detail">
          <div className="product-hero">
            {hero ? (
              <Image
                src={hero.url}
                alt={hero.alt}
                width={hero.width}
                height={hero.height}
                priority
                sizes="(max-width: 760px) 100vw, 52vw"
              />
            ) : null}
          </div>
          <VariantPicker product={product} />
        </div>
      </section>

      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd(product)) }}
      />

      {product.relatedProducts.length > 0 ? (
        <section className="section">
          <div className="container">
            <div className="section-head">
              <h2>San pham lien quan</h2>
            </div>
            <ProductGrid
              data={{
                items: product.relatedProducts,
                pageInfo: { hasNextPage: false },
                facets: {
                  roastLevel: [],
                  process: [],
                  tastingNotes: [],
                  price: { min: 0, max: 0 }
                }
              }}
            />
          </div>
        </section>
      ) : null}
    </>
  );
}

function productJsonLd(product: Awaited<ReturnType<typeof api.getProduct>>) {
  const firstVariant = product.variants[0];
  const availability =
    product.stockStatus === "sold_out"
      ? "https://schema.org/OutOfStock"
      : product.stockStatus === "preorder"
        ? "https://schema.org/PreOrder"
        : "https://schema.org/InStock";

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.seoDescription ?? product.description,
    image: product.images.map((image) => image.url),
    sku: firstVariant?.sku,
    offers: {
      "@type": "Offer",
      price: firstVariant?.priceVnd ?? product.priceFromVnd,
      priceCurrency: "VND",
      availability
    }
  };
}
