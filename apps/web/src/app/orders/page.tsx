import { OrdersListClient } from "@/components/features/orders/orders-list-client";

export const metadata = {
  title: "Don hang cua toi",
  robots: { index: false }
};

export default function OrdersPage() {
  return (
    <section className="section">
      <div className="container narrow">
        <div className="section-head">
          <h1 className="page-title">Don hang cua toi</h1>
        </div>
        <OrdersListClient />
      </div>
    </section>
  );
}
