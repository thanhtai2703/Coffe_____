import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { Redis } from "ioredis";
import { sqlClient } from "../../db/client.js";
import { env } from "../../config/env.js";

@Controller()
export class HealthController {
  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get("ready")
  async ready() {
    try {
      await sqlClient`SELECT 1`;
      const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 0 });
      await redis.connect();
      await redis.ping();
      await redis.quit();
      return { status: "ready" };
    } catch {
      throw new ServiceUnavailableException("Dependency is not ready");
    }
  }
}
