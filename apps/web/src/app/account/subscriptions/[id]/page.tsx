import { SubscriptionDetailClient } from "@/components/features/subscription/subscription-detail-client";

export const metadata = {
  title: "Chi tiết đăng ký",
  robots: { index: false }
};

export default async function SubscriptionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="section">
      <div className="container narrow">
        <SubscriptionDetailClient id={id} />
      </div>
    </section>
  );
}
