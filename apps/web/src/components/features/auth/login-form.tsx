"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./auth-provider";

export function LoginForm() {
  const router = useRouter();
  const { login, error } = useAuth();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      await login({
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? "")
      });
      router.push("/cart");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="form-panel" onSubmit={onSubmit}>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error ? <p className="notice danger">{error}</p> : null}
      <button className="button" type="submit" disabled={pending}>
        {pending ? "Dang login..." : "Login"}
      </button>
    </form>
  );
}
