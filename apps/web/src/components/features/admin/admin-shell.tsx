"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/features/auth/auth-provider";

const NAV = [
  { href: "/admin", label: "Dashboard", exact: true },
  { href: "/admin/orders", label: "Đơn hàng" },
  { href: "/admin/products", label: "Sản phẩm" },
  { href: "/admin/batches", label: "Lô rang" },
  { href: "/admin/inventory", label: "Tồn kho" },
  { href: "/admin/coupons", label: "Coupon" },
  { href: "/admin/subscriptions", label: "Đăng ký" }
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();

  if (loading) {
    return <div className="admin-gate">Đang tải...</div>;
  }
  if (!user || (user.role !== "staff" && user.role !== "owner")) {
    return (
      <div className="admin-gate">
        <h1>Khu vực quản trị</h1>
        <p className="muted">Bạn cần đăng nhập bằng tài khoản staff hoặc owner.</p>
        <Link className="button" href="/login">
          Đăng nhập
        </Link>
      </div>
    );
  }

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-brand">Rang Xay · Admin</div>
        <nav>
          {NAV.map((item) => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href} className={active ? "active" : ""}>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="admin-user">
          <span>{user.email}</span>
          <span className="badge">{user.role}</span>
        </div>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  );
}
