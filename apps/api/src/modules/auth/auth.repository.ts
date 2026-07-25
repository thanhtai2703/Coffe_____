import { Injectable } from "@nestjs/common";
import type { AuthUser } from "@rangxay/contracts";
import { sqlClient as sql } from "../../db/client.js";

export type UserRow = AuthUser & {
  password_hash: string | null;
};

export type RefreshTokenRow = {
  id: string;
  user_id: string;
  token_hash: string;
  family_id: string;
  parent_id: string | null;
  expires_at: Date;
  revoked_at: Date | null;
  used_at: Date | null;
  email: string;
  name: string;
  role: "customer" | "staff" | "owner";
};

@Injectable()
export class AuthRepository {
  async findUserByEmail(email: string) {
    const rows = await sql.unsafe<UserRow[]>(
      `
      SELECT id, email::text, password_hash, name, role
      FROM users
      WHERE email = $1
      LIMIT 1
      `,
      [email]
    );
    return rows[0];
  }

  async createUser(input: { id: string; email: string; passwordHash: string; name: string }) {
    const rows = await sql.unsafe<AuthUser[]>(
      `
      INSERT INTO users (id, email, password_hash, name)
      VALUES ($1, $2, $3, $4)
      RETURNING id, email::text, name, role
      `,
      [input.id, input.email, input.passwordHash, input.name]
    );
    return rows[0];
  }

  async insertRefreshToken(input: {
    id: string;
    userId: string;
    tokenHash: string;
    familyId: string;
    parentId?: string | undefined;
    userAgent?: string | undefined;
    ip?: string | undefined;
    expiresAt: Date;
  }) {
    await sql.unsafe(
      `
      INSERT INTO refresh_tokens (
        id,
        user_id,
        token_hash,
        family_id,
        parent_id,
        user_agent,
        ip,
        expires_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, '')::inet, $8)
      `,
      [
        input.id,
        input.userId,
        input.tokenHash,
        input.familyId,
        input.parentId ?? null,
        input.userAgent ?? null,
        input.ip ?? "",
        input.expiresAt
      ]
    );
  }

  async findRefreshTokenByHash(tokenHash: string) {
    const rows = await sql.unsafe<RefreshTokenRow[]>(
      `
      SELECT
        rt.id,
        rt.user_id,
        rt.token_hash,
        rt.family_id,
        rt.parent_id,
        rt.expires_at,
        rt.revoked_at,
        rt.used_at,
        u.email::text,
        u.name,
        u.role
      FROM refresh_tokens rt
      JOIN users u ON u.id = rt.user_id
      WHERE rt.token_hash = $1
      LIMIT 1
      `,
      [tokenHash]
    );
    return rows[0];
  }

  async rotateRefreshToken(input: {
    oldTokenId: string;
    newTokenId: string;
    userId: string;
    tokenHash: string;
    familyId: string;
    userAgent?: string | undefined;
    ip?: string | undefined;
    expiresAt: Date;
  }) {
    await sql.begin(async (tx) => {
      await tx`
        UPDATE refresh_tokens
        SET used_at = now()
        WHERE id = ${input.oldTokenId}
      `;
      await tx`
        INSERT INTO refresh_tokens (
          id,
          user_id,
          token_hash,
          family_id,
          parent_id,
          user_agent,
          ip,
          expires_at
        )
        VALUES (
          ${input.newTokenId},
          ${input.userId},
          ${input.tokenHash},
          ${input.familyId},
          ${input.oldTokenId},
          ${input.userAgent ?? null},
          NULLIF(${input.ip ?? ""}, '')::inet,
          ${input.expiresAt}
        )
      `;
    });
  }

  async revokeRefreshToken(tokenHash: string) {
    await sql.unsafe(
      `
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, now())
      WHERE token_hash = $1
      `,
      [tokenHash]
    );
  }

  async revokeRefreshFamily(familyId: string) {
    await sql.unsafe(
      `
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, now())
      WHERE family_id = $1
      `,
      [familyId]
    );
  }
}
