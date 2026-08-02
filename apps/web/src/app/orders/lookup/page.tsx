import { OrderLookupClient } from "@/components/features/orders/order-lookup-client";

export const metadata = {
  title: "Tra cuu don hang",
  robots: { index: false }
};

export default function OrderLookupPage() {
  return (
    <section className="section">
      <div className="container narrow">
        <div className="section-head">
          <h1 className="page-title">Tra cuu don hang</h1>
        </div>
        <OrderLookupClient />
      </div>
    </section>
  );
}
