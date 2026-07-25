"use client";

import Link from "next/link";
import { useAuth } from "./auth-provider";

export function AuthNav() {
  const { user, loading, logout } = useAuth();

  if (loading) return <span className="muted">...</span>;

  if (!user) {
    return (
      <>
        <Link href="/login">Login</Link>
        <Link href="/register">Register</Link>
      </>
    );
  }

  return (
    <>
      <Link href="/account/addresses">{user.name || user.email}</Link>
      <button className="link-button" type="button" onClick={() => void logout()}>
        Logout
      </button>
    </>
  );
}
