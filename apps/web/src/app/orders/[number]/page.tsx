import { OrderDetailClient } from "@/components/features/orders/order-detail-client";

export const metadata = {
  title: "Chi tiet don hang",
  robots: { index: false }
};

export default async function OrderPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  return (
    <section className="section">
      <div className="container narrow">
        <div className="section-head">
          <h1 className="page-title">Don hang</h1>
        </div>
        <OrderDetailClient number={number} />
      </div>
    </section>
  );
}
