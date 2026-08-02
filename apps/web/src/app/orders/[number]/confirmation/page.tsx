import { OrderConfirmationClient } from "@/components/features/orders/order-confirmation-client";

export const metadata = {
  title: "Xac nhan don hang",
  robots: { index: false }
};

export default async function OrderConfirmationPage({
  params
}: {
  params: Promise<{ number: string }>;
}) {
  const { number } = await params;
  return (
    <section className="section">
      <div className="container narrow">
        <OrderConfirmationClient number={number} />
      </div>
    </section>
  );
}
