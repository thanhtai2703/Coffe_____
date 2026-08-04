import { Controller, Get, Inject, Res } from "@nestjs/common";
import type { Response } from "express";
import { Redis } from "ioredis";
import { sqlClient } from "../../db/client.js";
import { env } from "../../config/env.js";
import { serviceName } from "../../lib/log.js";
import { HEALTH_DEPENDENCIES, type HealthDependency } from "./health.dependencies.js";

/** A dependency that cannot answer in this long is down as far as traffic is concerned. */
const CHECK_TIMEOUT_MS = 2_000;

function withTimeout<T>(work: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label} check timed out`)), CHECK_TIMEOUT_MS);
      timer.unref();
    })
  ]);
}

async function checkDatabase(): Promise<void> {
  await withTimeout(sqlClient`SELECT 1`, "database");
}

async function checkRedis(): Promise<void> {
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 0 });
  try {
    await withTimeout(redis.connect().then(() => redis.ping()), "redis");
  } finally {
    // quit() on a half-open connection can itself reject; the check result is
    // already decided, so failing to close cleanly must not change it.
    redis.disconnect();
  }
}

const CHECKS: Record<HealthDependency, () => Promise<void>> = {
  database: checkDatabase,
  redis: checkRedis
};

@Controller()
export class HealthController {
  constructor(
    @Inject(HEALTH_DEPENDENCIES) private readonly dependencies: readonly HealthDependency[]
  ) {}

  /** Liveness: is this process running? Deliberately touches nothing else. */
  @Get("health")
  health() {
    return { status: "ok", service: serviceName() };
  }

  /**
   * Readiness: can this service serve traffic right now? Answers with the
   * per-dependency result either way, so a 503 says which one is down instead
   * of leaving you to guess across eight services.
   */
  @Get("ready")
  async ready(@Res({ passthrough: true }) response: Response) {
    const results = await Promise.all(
      this.dependencies.map(async (dependency) => {
        try {
          await CHECKS[dependency]();
          return [dependency, "ok"] as const;
        } catch (err) {
          return [dependency, String(err)] as const;
        }
      })
    );

    const checks = Object.fromEntries(results);
    const failed = results.filter(([, result]) => result !== "ok").map(([dependency]) => dependency);

    if (failed.length > 0) {
      response.status(503);
      return { status: "unavailable", service: serviceName(), failed, checks };
    }

    return { status: "ready", service: serviceName(), checks };
  }
}
