"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { AuthUser, CartMergeResponse, LoginInput, RegisterInput } from "@rangxay/contracts";
import { api, ApiError } from "@/lib/api-client";

type AuthContextValue = {
  user?: AuthUser | undefined;
  loading: boolean;
  error?: string | undefined;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const [mergeNotice, setMergeNotice] = useState<CartMergeResponse | undefined>();

  useEffect(() => {
    api
      .refresh()
      .then((response) => {
        api.setAccessToken(response.accessToken);
        setUser(response.user);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  async function finishAuth(response: Awaited<ReturnType<typeof api.login>>) {
    api.setAccessToken(response.accessToken);
    setUser(response.user);
    const merge = await api.mergeCart();
    setMergeNotice(hasMergeNotice(merge) ? merge : undefined);
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      error,
      async login(input) {
        setError(undefined);
        try {
          await finishAuth(await api.login(input));
        } catch (err) {
          setError(err instanceof ApiError ? err.message : "Could not login");
          throw err;
        }
      },
      async register(input) {
        setError(undefined);
        try {
          await finishAuth(await api.register(input));
        } catch (err) {
          setError(err instanceof ApiError ? err.message : "Could not register");
          throw err;
        }
      },
      async logout() {
        await api.logout().catch(() => undefined);
        api.setAccessToken(undefined);
        setUser(undefined);
      }
    }),
    [error, loading, user]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {mergeNotice ? <MergeDialog notice={mergeNotice} onClose={() => setMergeNotice(undefined)} /> : null}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}

function hasMergeNotice(notice: CartMergeResponse) {
  return notice.removed.length > 0 || notice.adjusted.length > 0 || notice.priceChanges.length > 0;
}

function MergeDialog({ notice, onClose }: { notice: CartMergeResponse; onClose: () => void }) {
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="merge-title">
        <h2 id="merge-title">Gio hang da duoc cap nhat</h2>
        <div className="notice-list">
          {notice.priceChanges.map((item) => (
            <p key={`price-${item.variantId}`}>
              {item.label}: gia doi {item.from.toLocaleString("vi-VN")}d to {item.to.toLocaleString("vi-VN")}d
            </p>
          ))}
          {notice.adjusted.map((item) => (
            <p key={`adjust-${item.variantId}`}>
              {item.label}: da giam so luong {item.from} to {item.to}
            </p>
          ))}
          {notice.removed.map((item) => (
            <p key={`remove-${item.variantId}`}>{item.label}: da bo vi khong con ban</p>
          ))}
        </div>
        <button className="button" type="button" onClick={onClose}>
          Da hieu
        </button>
      </div>
    </div>
  );
}
