import { AdminOrderDetailClient } from "@/components/features/admin/admin-order-detail-client";

export default async function AdminOrderDetailPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  return <AdminOrderDetailClient number={number} />;
}
