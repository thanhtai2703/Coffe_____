import { Injectable } from "@nestjs/common";
import type { AddressInput, AddressPatchInput, AddressResponse } from "@rangxay/contracts";
import { sqlClient as sql } from "../../db/client.js";

type AddressRow = {
  id: string;
  recipient: string;
  phone: string;
  line1: string;
  ward: string;
  district: string;
  province: string;
  note: string | null;
  is_default: boolean;
};

@Injectable()
export class AddressesRepository {
  async list(userId: string) {
    const rows = await sql.unsafe<AddressRow[]>(
      `
      SELECT id, recipient, phone, line1, ward, district, province, note, is_default
      FROM addresses
      WHERE user_id = $1 AND deleted_at IS NULL
      ORDER BY is_default DESC, id ASC
      `,
      [userId]
    );
    return rows.map(mapAddress);
  }

  async create(userId: string, id: string, input: AddressInput) {
    await sql.begin(async (tx) => {
      if (input.isDefault) {
        await tx`UPDATE addresses SET is_default = false WHERE user_id = ${userId} AND deleted_at IS NULL`;
      }
      await tx`
        INSERT INTO addresses (
          id,
          user_id,
          recipient,
          phone,
          line1,
          ward,
          district,
          province,
          note,
          is_default
        )
        VALUES (
          ${id},
          ${userId},
          ${input.recipient},
          ${input.phone},
          ${input.line1},
          ${input.ward},
          ${input.district},
          ${input.province},
          ${input.note ?? null},
          ${input.isDefault ?? false}
        )
      `;
    });
    return this.get(userId, id);
  }

  async get(userId: string, id: string) {
    const rows = await sql.unsafe<AddressRow[]>(
      `
      SELECT id, recipient, phone, line1, ward, district, province, note, is_default
      FROM addresses
      WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL
      LIMIT 1
      `,
      [userId, id]
    );
    return rows[0] ? mapAddress(rows[0]) : undefined;
  }

  async update(userId: string, id: string, input: AddressPatchInput) {
    await sql.begin(async (tx) => {
      if (input.isDefault === true) {
        await tx`UPDATE addresses SET is_default = false WHERE user_id = ${userId} AND deleted_at IS NULL`;
      }
      await tx`
        UPDATE addresses
        SET recipient = COALESCE(${input.recipient ?? null}, recipient),
            phone = COALESCE(${input.phone ?? null}, phone),
            line1 = COALESCE(${input.line1 ?? null}, line1),
            ward = COALESCE(${input.ward ?? null}, ward),
            district = COALESCE(${input.district ?? null}, district),
            province = COALESCE(${input.province ?? null}, province),
            note = COALESCE(${input.note ?? null}, note),
            is_default = COALESCE(${input.isDefault ?? null}, is_default)
        WHERE user_id = ${userId}
          AND id = ${id}
          AND deleted_at IS NULL
      `;
    });
    return this.get(userId, id);
  }

  async delete(userId: string, id: string) {
    await sql.unsafe(
      `
      UPDATE addresses
      SET deleted_at = now(),
          is_default = false
      WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL
      `,
      [userId, id]
    );
  }
}

function mapAddress(row: AddressRow): AddressResponse {
  return {
    id: row.id,
    recipient: row.recipient,
    phone: row.phone,
    line1: row.line1,
    ward: row.ward,
    district: row.district,
    province: row.province,
    note: row.note ?? undefined,
    isDefault: row.is_default
  };
}
