import { Suspense } from "react";
import { AdminOrdersClient } from "@/components/features/admin/admin-orders-client";

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<div className="table-state">Đang tải...</div>}>
      <AdminOrdersClient />
    </Suspense>
  );
}
