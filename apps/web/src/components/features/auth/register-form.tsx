"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./auth-provider";

export function RegisterForm() {
  const router = useRouter();
  const { register, error } = useAuth();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      await register({
        name: String(form.get("name") ?? ""),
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
        Name
        <input name="name" autoComplete="name" required />
      </label>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      {error ? <p className="notice danger">{error}</p> : null}
      <button className="button" type="submit" disabled={pending}>
        {pending ? "Dang tao..." : "Register"}
      </button>
    </form>
  );
}
