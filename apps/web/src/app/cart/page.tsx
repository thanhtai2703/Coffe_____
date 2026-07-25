import { CartPageClient } from "@/components/features/cart/cart-page-client";

export default function CartPage() {
  return (
    <section className="section">
      <div className="container">
        <div className="section-head">
          <h1 className="page-title">Gio hang</h1>
        </div>
        <CartPageClient />
      </div>
    </section>
  );
}
