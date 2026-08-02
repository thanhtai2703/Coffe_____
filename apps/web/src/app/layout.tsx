import type { Metadata } from "next";
import Link from "next/link";
import { Providers } from "@/app/providers";
import { AuthNav } from "@/components/features/auth/auth-nav";
import { CartBadge } from "@/components/features/cart/cart-badge";
import { CartDrawer } from "@/components/features/cart/cart-drawer";
import { SearchPalette } from "@/components/features/search/search-palette";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://rangxay.local"),
  title: {
    default: "Rang Xay",
    template: "%s | Rang Xay"
  },
  description: "Ca phe dac san rang theo lo, co ngay rang va ton kho minh bach."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <Providers>
          <div className="shell">
            <header className="site-header">
              <div className="site-bar">
                <Link className="brand" href="/">
                  Rang Xay
                </Link>
                <nav className="nav" aria-label="Primary">
                  <Link href="/products">Products</Link>
                  <Link href="/collections/all">Collections</Link>
                  <Link href="/collections/light-roast">Light roast</Link>
                  <Link href="/orders">Don hang</Link>
                  <Link href="/account/subscriptions">Đăng ký</Link>
                  <SearchPalette />
                  <AuthNav />
                  <CartBadge />
                </nav>
              </div>
            </header>
            <main>{children}</main>
            <CartDrawer />
            <footer className="site-footer">
              <div className="site-bar">
                <span>Rang theo lo nho</span>
                <span className="muted">Phase 3 checkout</span>
              </div>
            </footer>
          </div>
        </Providers>
      </body>
    </html>
  );
}
