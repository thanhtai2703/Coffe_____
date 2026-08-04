import { z } from "zod";
import { SERVICE_NAMES } from "./services.js";

const NODE_ENVS = ["development", "test", "production"] as const;

export type NodeEnv = (typeof NODE_ENVS)[number];

/**
 * Values that live in git (.env.example and the dev fallbacks below). They keep
 * `pnpm dev` zero-config, but a production process booting with one of them is
 * signing real tokens with a publicly known secret — so they are rejected
 * outright rather than warned about. Only genuinely secret values belong here:
 * a self-hosted deploy may legitimately point at localhost.
 */
const DEV_PLACEHOLDERS = new Set([
  "postgres://postgres:dev@localhost:5432/rangxay",
  "dev-secret-change-me-dev-secret-change-me",
  "whsec_dev_change_me",
  "dev-revalidate-secret"
]);

/**
 * Built per-NODE_ENV instead of once, because the rule that matters is
 * conditional: outside production every variable has a working default so a
 * fresh clone runs with no setup, while production supplies all of them
 * explicitly or the process refuses to start.
 *
 * Exported for tests — the module-level parse below is what boots the app.
 */
export function createEnvSchema(nodeEnv: NodeEnv) {
  const isProduction = nodeEnv === "production";

  const prodRequired = (schema: z.ZodString, devDefault: string) => {
    const checked = schema.refine((value) => !isProduction || !DEV_PLACEHOLDERS.has(value), {
      message: "is a development placeholder committed to the repo — generate a real value"
    });
    return isProduction ? checked : checked.default(devDefault);
  };

  /**
   * `z.coerce.boolean()` would read "false" as true (Boolean("false")), which
   * on COOKIE_SECURE fails open in the wrong direction. Accept only the four
   * spellings and reject typos.
   */
  const flag = (devDefault: boolean) =>
    z
      .enum(["true", "false", "1", "0"])
      .default(devDefault ? "true" : "false")
      .transform((value) => value === "true" || value === "1");

  return z.object({
    NODE_ENV: z.enum(NODE_ENVS).default("development"),
    /**
     * Which service this process runs as. Unset means the monolith, so an
     * existing deployment keeps working untouched.
     */
    SERVICE_NAME: z.enum(SERVICE_NAMES).optional(),
    DATABASE_URL: prodRequired(z.string().url(), "postgres://postgres:dev@localhost:5432/rangxay"),
    REDIS_URL: prodRequired(z.string().url(), "redis://localhost:6379"),
    /**
     * Deliberately has no default: an unset PORT falls back to the service's
     * own default port (config/services.ts), which is what keeps eight services
     * from all trying to bind 3001 locally. Platforms that inject PORT win.
     */
    PORT: z.coerce.number().int().positive().optional(),
    WEB_ORIGIN: prodRequired(z.string().url(), "http://localhost:3000"),
    JWT_SECRET: prodRequired(z.string().min(32), "dev-secret-change-me-dev-secret-change-me"),
    PAYMENT_WEBHOOK_SECRET: prodRequired(z.string().min(16), "whsec_dev_change_me"),
    REVALIDATE_SECRET: prodRequired(z.string().min(16), "dev-revalidate-secret"),
    COOKIE_SECURE: flag(isProduction)
  });
}

function describeIssue(issue: z.ZodIssue): string {
  const name = issue.path.join(".") || "(root)";
  if (issue.code === "invalid_type" && issue.received === "undefined") {
    return `${name}: missing — required in production, no default is applied`;
  }
  return `${name}: ${issue.message}`;
}

function failFast(nodeEnv: string, problems: string[]): never {
  console.error(
    [
      `Invalid environment configuration (NODE_ENV=${nodeEnv}):`,
      ...problems.map((problem) => `  - ${problem}`),
      "",
      "Set these variables before starting the process. See .env.example for the full list."
    ].join("\n")
  );
  process.exit(1);
}

const nodeEnvResult = z.enum(NODE_ENVS).default("development").safeParse(process.env.NODE_ENV);
if (!nodeEnvResult.success) {
  failFast(String(process.env.NODE_ENV), [`NODE_ENV: must be one of ${NODE_ENVS.join(" | ")}`]);
}

const parsed = createEnvSchema(nodeEnvResult.data).safeParse(process.env);
if (!parsed.success) {
  failFast(nodeEnvResult.data, parsed.error.issues.map(describeIssue));
}

export const env = parsed.data;
