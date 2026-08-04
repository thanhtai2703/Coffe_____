import "reflect-metadata";
import type { INestApplication, Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ApiExceptionFilter } from "./common/filters/api-exception.filter.js";
import { RequestIdInterceptor } from "./common/interceptors/request-id.interceptor.js";
import { env } from "./config/env.js";
import { DEFAULT_PORTS, type HttpServiceName } from "./config/services.js";
import { sqlClient } from "./db/client.js";
import { pendingMigrations } from "./db/schema-version.js";
import { log, setServiceName } from "./lib/log.js";

/**
 * No service migrates on boot — with seven of them starting at once that is a
 * race, and a half-migrated schema is worse than a refused start. The migrator
 * owns the schema; everyone else verifies and gets out of the way.
 *
 * An unreachable database is fatal in production and a warning in development,
 * where running a service without Postgres is a normal thing to do.
 */
async function assertSchemaReady(): Promise<void> {
  try {
    const pending = await pendingMigrations(sqlClient);
    if (pending.length === 0) return;

    log.error("refusing to start: schema is behind the code", {
      pending,
      fix: "run `pnpm db:migrate` (or let the migrator container finish) before starting this service"
    });
    process.exit(1);
  } catch (err) {
    if (env.NODE_ENV === "production") {
      log.error("refusing to start: cannot verify schema", { error: String(err) });
      process.exit(1);
    }
    log.warn("schema check skipped — database unreachable", { error: String(err) });
  }
}

/**
 * One HTTP service, however many of them we end up running. Everything applied
 * here is cross-cutting and must be identical in every service — an error
 * envelope that differs between services, or a request id that survives one hop
 * but not the next, defeats the point of splitting them.
 *
 * `rawBody` stays on everywhere even though only the payment service verifies
 * webhook signatures: it costs nothing and removes a way to break payments by
 * moving a controller.
 */
export async function createService(
  name: HttpServiceName,
  rootModule: Type<unknown>
): Promise<INestApplication> {
  setServiceName(name);
  const port = env.PORT ?? DEFAULT_PORTS[name];

  await assertSchemaReady();

  const app = await NestFactory.create(rootModule, { bufferLogs: true, rawBody: true });

  app.setGlobalPrefix("v1");
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new RequestIdInterceptor());
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });

  await app.listen(port);
  log.info("service started", { port, nodeEnv: env.NODE_ENV });

  return app;
}
