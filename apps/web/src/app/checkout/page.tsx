import { CheckoutClient } from "@/components/features/checkout/checkout-client";

export const metadata = {
  title: "Thanh toan",
  robots: { index: false }
};

export default function CheckoutPage() {
  return (
    <section className="section">
      <div className="container">
        <div className="section-head">
          <h1 className="page-title">Thanh toan</h1>
        </div>
        <CheckoutClient />
      </div>
    </section>
  );
}
