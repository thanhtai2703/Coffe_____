"use client";

import { useQuery } from "@tanstack/react-query";
import type { DashboardStats } from "@rangxay/contracts";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

function compactVnd(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}tr`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

export function DashboardClient() {
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.dashboard(),
    queryFn: api.admin.dashboard
  });

  if (isLoading) return <div className="table-state">Đang tải bảng điều khiển...</div>;
  if (error || !data) return <div className="table-state danger">Không tải được số liệu.</div>;

  return (
    <div className="admin-page">
      <h1>Dashboard</h1>
      <div className="stat-grid">
        <Stat label="Doanh thu 30 ngày" value={`${compactVnd(data.revenue30dVnd)}₫`} />
        <Stat label="Đơn hàng" value={String(data.orders30d)} />
        <Stat label="AOV" value={`${compactVnd(data.aovVnd)}₫`} />
        <Stat label="Chờ xử lý" value={`${data.pendingOrders} đơn`} />
        <Stat label="Sắp hết hàng" value={`${data.lowStockVariants} variant`} />
        <Stat label="Tỉ lệ hủy" value={`${data.cancelRate}%`} />
        <Stat label="MRR" value={`${compactVnd(data.mrrVnd)}₫`} />
        <Stat label="Đăng ký active" value={String(data.activeSubscriptions)} />
        <Stat label="Churn tháng" value={`${data.subscriptionChurnRate}%`} />
      </div>

      <section className="admin-card">
        <h2>Doanh thu theo ngày</h2>
        <RevenueChart data={data.revenueByDay} />
      </section>

      <section className="admin-card">
        <h2>Top sản phẩm</h2>
        <TopProducts data={data.topProducts} />
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
    </div>
  );
}

function RevenueChart({ data }: { data: DashboardStats["revenueByDay"] }) {
  if (data.length === 0) return <p className="muted">Chưa có dữ liệu.</p>;
  const max = Math.max(...data.map((d) => d.revenueVnd), 1);
  return (
    <div className="bar-chart">
      {data.map((point) => (
        <div className="bar-col" key={point.day} title={`${point.day}: ${compactVnd(point.revenueVnd)}₫`}>
          <div className="bar" style={{ height: `${Math.max(2, (point.revenueVnd / max) * 100)}%` }} />
        </div>
      ))}
    </div>
  );
}

function TopProducts({ data }: { data: DashboardStats["topProducts"] }) {
  if (data.length === 0) return <p className="muted">Chưa có dữ liệu.</p>;
  const max = Math.max(...data.map((d) => d.unitsSold), 1);
  return (
    <div className="top-products">
      {data.map((product) => (
        <div className="top-row" key={product.productName}>
          <span className="top-name">{product.productName}</span>
          <div className="top-bar-track">
            <div className="top-bar" style={{ width: `${(product.unitsSold / max) * 100}%` }} />
          </div>
          <span className="top-units">{product.unitsSold}</span>
        </div>
      ))}
    </div>
  );
}
