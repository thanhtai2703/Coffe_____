import { Injectable } from "@nestjs/common";
import { ErrorCode, type AuthUser } from "@rangxay/contracts";
import type { Request } from "express";
import { z } from "zod";
import { sqlClient as sql } from "../../db/client.js";
import { DomainError } from "../../lib/domain-error.js";
import { AuditService } from "./audit.service.js";

const setRoleSchema = z.object({
  email: z.string().email(),
  role: z.enum(["customer", "staff", "owner"])
});

@Injectable()
export class AdminStaffService {
  constructor(private readonly audit: AuditService) {}

  async list() {
    return sql.unsafe<Array<{ id: string; email: string; name: string; role: string; created_at: Date }>>(
      `SELECT id, email, name, role, created_at FROM users WHERE role IN ('staff', 'owner') ORDER BY created_at ASC`
    );
  }

  async setRole(body: unknown, actor: AuthUser, request: Request) {
    const input = setRoleSchema.parse(body);
    const rows = await sql.unsafe<Array<{ id: string; role: string }>>(
      `SELECT id, role FROM users WHERE email = $1 LIMIT 1`,
      [input.email]
    );
    const user = rows[0];
    if (!user) throw new DomainError(ErrorCode.NOT_FOUND, "User not found", { email: input.email }, 404);

    await sql.unsafe(`UPDATE users SET role = $2 WHERE id = $1`, [user.id, input.role]);
    await this.audit.log({
      actor,
      action: "staff.set_role",
      entityType: "user",
      entityId: user.id,
      before: { role: user.role },
      after: { role: input.role },
      request
    });
    return { id: user.id, email: input.email, role: input.role };
  }
}
