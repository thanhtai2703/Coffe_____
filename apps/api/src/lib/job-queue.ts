import { Injectable } from "@nestjs/common";
import { Redis } from "ioredis";
import { env } from "../config/env.js";

export type JobName =
  | "send-order-confirmation"
  | "send-payment-failed"
  | "send-refund"
  | "auto-refund";

/**
 * Minimal Redis-list-backed job queue. Enough to enqueue side effects outside
 * request/webhook transactions and let the worker process consume them. A
 * production build would swap this for BullMQ (delayed jobs, retries, DLQ) —
 * the interface stays the same, which is why callers only see enqueue().
 */
@Injectable()
export class JobQueue {
  private readonly redis: Redis;
  private readonly key = "rangxay:jobs";

  constructor() {
    this.redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
    this.redis.connect().catch((err) => {
      console.error(JSON.stringify({ level: "warn", message: "job queue redis unavailable", error: String(err) }));
    });
  }

  async enqueue(name: JobName, payload: Record<string, unknown>): Promise<void> {
    try {
      await this.redis.rpush(this.key, JSON.stringify({ name, payload, enqueuedAt: Date.now() }));
    } catch (err) {
      // Never fail the caller because the queue is down; log and move on.
      console.error(JSON.stringify({ level: "error", message: "enqueue failed", name, error: String(err) }));
    }
  }

  async dequeueBlocking(timeoutSeconds = 5): Promise<{ name: JobName; payload: Record<string, unknown> } | null> {
    const result = await this.redis.blpop(this.key, timeoutSeconds);
    if (!result) return null;
    return JSON.parse(result[1]);
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
