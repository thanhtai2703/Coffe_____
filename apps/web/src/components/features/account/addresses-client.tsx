"use client";

import { FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { useAuth } from "@/components/features/auth/auth-provider";

export function AddressesClient() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: queryKeys.addresses(),
    queryFn: api.getAddresses,
    enabled: Boolean(user)
  });

  const createMutation = useMutation({
    mutationFn: api.createAddress,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.addresses() })
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteAddress,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.addresses() })
  });

  if (loading) return <p className="muted">Dang kiem tra dang nhap...</p>;
  if (!user) {
    return (
      <div className="empty-state">
        <h1>Can dang nhap</h1>
        <Link className="button" href="/login">
          Login
        </Link>
      </div>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    createMutation.mutate(
      {
        recipient: String(form.get("recipient") ?? ""),
        phone: String(form.get("phone") ?? ""),
        line1: String(form.get("line1") ?? ""),
        ward: String(form.get("ward") ?? ""),
        district: String(form.get("district") ?? ""),
        province: String(form.get("province") ?? ""),
        note: String(form.get("note") ?? "") || undefined,
        isDefault: form.get("isDefault") === "on"
      },
      {
        onSuccess: () => event.currentTarget.reset()
      }
    );
  }

  return (
    <div className="address-layout">
      <form className="form-panel" onSubmit={onSubmit}>
        <label>
          Recipient
          <input name="recipient" required />
        </label>
        <label>
          Phone
          <input name="phone" required />
        </label>
        <label>
          Address
          <input name="line1" required />
        </label>
        <label>
          Ward
          <input name="ward" required />
        </label>
        <label>
          District
          <input name="district" required />
        </label>
        <label>
          Province
          <input name="province" required />
        </label>
        <label>
          Note
          <input name="note" />
        </label>
        <label className="inline-check">
          <input name="isDefault" type="checkbox" />
          Default
        </label>
        <button className="button" type="submit" disabled={createMutation.isPending}>
          Add address
        </button>
      </form>

      <div className="address-list">
        {data?.map((address) => (
          <article className="address-item" key={address.id}>
            <div>
              <strong>
                {address.recipient}
                {address.isDefault ? " · Default" : ""}
              </strong>
              <p className="muted">
                {address.line1}, {address.ward}, {address.district}, {address.province}
              </p>
              <p className="muted">{address.phone}</p>
            </div>
            <button className="link-button danger" type="button" onClick={() => deleteMutation.mutate(address.id)}>
              Delete
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
