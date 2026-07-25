import Link from "next/link";
import { api } from "@/lib/api-client";
import { ProductGrid } from "@/components/features/catalog/product-grid";

export const revalidate = 300;

export default async function HomePage() {
  const [products, collections] = await Promise.all([
    api.getProducts({ pageSize: 4 }),
    api.getCollections()
  ]);

  return (
    <>
      <section className="hero">
        <div className="container">
          <h1>Rang Xay</h1>
          <p>
            Ca phe dac san rang theo lo nho, hien ngay rang va trang thai ton kho cho tung
            variant truoc khi ban chon.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <h2>Lo dang ban</h2>
              <p className="muted">Nhung san pham active, lay truc tiep tu Catalog API.</p>
            </div>
            <Link className="button secondary" href="/products">
              Tat ca san pham
            </Link>
          </div>
          <ProductGrid data={products} />
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <h2>Collections</h2>
          </div>
          <div className="grid">
            {collections.map((collection) => (
              <Link className="product-card product-card-body" key={collection.id} href={`/collections/${collection.slug}`}>
                <h3>{collection.name}</h3>
                <p className="muted">{collection.description}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
