import { Injectable } from "@nestjs/common";
import type { AuthUser } from "@rangxay/contracts";
import type { Request } from "express";
import type { Sql, TransactionSql } from "postgres";
import { sqlClient } from "../../db/client.js";

export type AuditInput = {
  actor: AuthUser;
  action: string; // e.g. "order.refund", "product.update", "coupon.create"
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  request?: Request;
};

/**
 * Writes audit rows from the service layer (not a DB trigger) so the actor is
 * known from request context. Accepts an optional transaction so an audit row
 * commits atomically with the change it records.
 */
@Injectable()
export class AuditService {
  async log(input: AuditInput, tx?: TransactionSql | Sql): Promise<void> {
    const runner = tx ?? sqlClient;
    const ip = input.request ? ipFrom(input.request) : null;
    const userAgent = input.request?.headers["user-agent"] ?? null;
    await runner.unsafe(
      `
      INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, before, after, ip, user_agent)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
      [
        input.actor.id,
        input.actor.email,
        input.action,
        input.entityType,
        input.entityId,
        input.before === undefined ? null : JSON.stringify(input.before),
        input.after === undefined ? null : JSON.stringify(input.after),
        ip,
        userAgent
      ]
    );
  }

  async list(entityType: string, entityId: string) {
    return sqlClient.unsafe<
      Array<{
        id: number;
        actor_email: string;
        action: string;
        before: unknown;
        after: unknown;
        created_at: Date;
      }>
    >(
      `SELECT id, actor_email, action, before, after, created_at
       FROM audit_logs WHERE entity_type = $1 AND entity_id = $2 ORDER BY created_at DESC LIMIT 100`,
      [entityType, entityId]
    );
  }
}

function ipFrom(request: Request): string | null {
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string") return forwarded.split(",")[0]?.trim() ?? null;
  return request.socket?.remoteAddress ?? null;
}
