import { SubscriptionsListClient } from "@/components/features/subscription/subscriptions-list-client";

export const metadata = {
  title: "Đăng ký định kỳ",
  robots: { index: false }
};

export default function SubscriptionsPage() {
  return (
    <section className="section">
      <div className="container narrow">
        <div className="section-head">
          <h1 className="page-title">Đăng ký định kỳ</h1>
        </div>
        <SubscriptionsListClient />
      </div>
    </section>
  );
}
