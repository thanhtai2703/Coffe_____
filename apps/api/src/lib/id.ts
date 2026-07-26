import { ulid } from "ulid";

/** Prefixed, sortable ids: ord_01hxyz..., rsv_..., pay_... */
export function id(prefix: string): string {
  return `${prefix}_${ulid().toLowerCase()}`;
}
