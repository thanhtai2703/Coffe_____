import { createService } from "./bootstrap.js";
import { env } from "./config/env.js";
import { isHttpService } from "./config/services.js";
import { SERVICE_MODULES } from "./services/registry.js";

/**
 * Universal entrypoint: SERVICE_NAME decides which modules this process loads.
 * Unset means the monolith, so running the API exactly as before still works.
 */
const name = env.SERVICE_NAME ?? "monolith";

if (!isHttpService(name)) {
  console.error(`SERVICE_NAME=${name} does not serve HTTP. Run worker.ts instead.`);
  process.exit(1);
}

await createService(name, SERVICE_MODULES[name]);
