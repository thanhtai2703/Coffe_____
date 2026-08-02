import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { ErrorCode } from "@rangxay/contracts";
import { sqlClient as sql } from "../db/client.js";
import { DomainError } from "./domain-error.js";

const IN_PROGRESS_TTL_MS = 60_000; // stuck in_progress older than this is treated as dead
const RECORD_TTL_MS = 24 * 60 * 60 * 1000;

export type IdempotentResult<T> = {
  code: number;
  body: T;
};

type KeyRow = {
  key: string;
  request_hash: string;
  status: "in_progress" | "completed";
  response_code: number | null;
  response_body: unknown;
  created_at: Date;
};

@Injectable()
export class IdempotencyService {
  /**
   * Run `handler` at most once per (key, request) pair.
   *  - First caller inserts an in_progress row and runs the handler.
   *  - Replays with the same body get the stored response verbatim.
   *  - Same key + different body → IDEMPOTENCY_KEY_REUSED (422).
   *  - Concurrent in_progress → IDEMPOTENCY_IN_PROGRESS (409), client retries.
   *  - A dead in_progress row (crashed handler) older than the TTL is reclaimed.
   */
  async run<T>(
    input: { key: string; endpoint: string; userId?: string | undefined; body: unknown },
    handler: () => Promise<IdempotentResult<T>>
  ): Promise<IdempotentResult<T>> {
    const requestHash = hashBody(input.body);
    const expiresAt = new Date(Date.now() + RECORD_TTL_MS);

    const inserted = await sql.unsafe<Array<{ key: string }>>(
      `
      INSERT INTO idempotency_keys (key, user_id, endpoint, request_hash, status, expires_at)
      VALUES ($1, $2, $3, $4, 'in_progress', $5)
      ON CONFLICT (key) DO NOTHING
      RETURNING key
      `,
      [input.key, input.userId ?? null, input.endpoint, requestHash, expiresAt]
    );

    if (inserted.length === 0) {
      return this.handleExisting(input.key, requestHash, expiresAt, input.endpoint, input.userId, handler);
    }

    return this.execute(input.key, handler);
  }

  private async handleExisting<T>(
    key: string,
    requestHash: string,
    expiresAt: Date,
    endpoint: string,
    userId: string | undefined,
    handler: () => Promise<IdempotentResult<T>>
  ): Promise<IdempotentResult<T>> {
    const rows = await sql.unsafe<KeyRow[]>(
      `SELECT key, request_hash, status, response_code, response_body, created_at FROM idempotency_keys WHERE key = $1`,
      [key]
    );
    const row = rows[0];
    if (!row) {
      // Raced away between INSERT and SELECT; treat as retryable.
      throw new DomainError(ErrorCode.IDEMPOTENCY_IN_PROGRESS, "Request is being processed", { key }, 409);
    }

    if (row.request_hash !== requestHash) {
      throw new DomainError(
        ErrorCode.IDEMPOTENCY_KEY_REUSED,
        "Idempotency key reused with a different request body",
        { key },
        422
      );
    }

    if (row.status === "completed") {
      return { code: row.response_code ?? 200, body: row.response_body as T };
    }

    // in_progress — reclaim it if the prior attempt is dead.
    const age = Date.now() - row.created_at.getTime();
    if (age > IN_PROGRESS_TTL_MS) {
      const reclaimed = await sql.unsafe<Array<{ key: string }>>(
        `
        UPDATE idempotency_keys
        SET status = 'in_progress', created_at = now(), request_hash = $2, expires_at = $3,
            endpoint = $4, user_id = $5, response_code = NULL, response_body = NULL
        WHERE key = $1 AND status = 'in_progress' AND created_at < $6
        RETURNING key
        `,
        [key, requestHash, expiresAt, endpoint, userId ?? null, new Date(Date.now() - IN_PROGRESS_TTL_MS)]
      );
      if (reclaimed.length > 0) return this.execute(key, handler);
    }

    throw new DomainError(ErrorCode.IDEMPOTENCY_IN_PROGRESS, "Request is being processed", { key }, 409);
  }

  private async execute<T>(
    key: string,
    handler: () => Promise<IdempotentResult<T>>
  ): Promise<IdempotentResult<T>> {
    try {
      const result = await handler();
      await sql.unsafe(
        `UPDATE idempotency_keys SET status = 'completed', response_code = $2, response_body = $3 WHERE key = $1`,
        [key, result.code, JSON.stringify(result.body)]
      );
      return result;
    } catch (err) {
      // Leave the row in_progress; the TTL reclaim path handles a crashed handler.
      // For a clean domain error we delete the key so the client can safely retry.
      if (err instanceof DomainError) {
        await sql.unsafe(`DELETE FROM idempotency_keys WHERE key = $1`, [key]);
      }
      throw err;
    }
  }
}

function hashBody(body: unknown): string {
  return createHash("sha256").update(JSON.stringify(body ?? null)).digest("hex");
}
