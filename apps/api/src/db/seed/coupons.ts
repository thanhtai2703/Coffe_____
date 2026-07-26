import { normalizeCouponCode } from "@rangxay/contracts";
import { sqlClient as sql } from "../client.js";

await sql`TRUNCATE coupon_redemptions, coupons CASCADE`;

await coupon({
  id: "cpn_welcome10",
  code: "WELCOME10",
  type: "percentage",
  value: 10,
  minSubtotalVnd: 200000,
  maxDiscountVnd: 50000
});

await coupon({
  id: "cpn_giam50k",
  code: "GIAM50K",
  type: "fixed_amount",
  value: 50000,
  minSubtotalVnd: 300000
});

await coupon({
  id: "cpn_freeship",
  code: "FREESHIP",
  type: "free_shipping",
  value: 0,
  minSubtotalVnd: 150000
});

console.log(JSON.stringify({ level: "info", message: "coupon seed complete" }));
await sql.end();

async function coupon(input: {
  id: string;
  code: string;
  type: "percentage" | "fixed_amount" | "free_shipping";
  value: number;
  minSubtotalVnd: number;
  maxDiscountVnd?: number;
}) {
  await sql`
    INSERT INTO coupons (id, code, code_normalized, type, value, min_subtotal_vnd, max_discount_vnd, usage_limit_per_user)
    VALUES (
      ${input.id},
      ${input.code},
      ${normalizeCouponCode(input.code)},
      ${input.type},
      ${input.value},
      ${input.minSubtotalVnd},
      ${input.maxDiscountVnd ?? null},
      1
    )
  `;
}
