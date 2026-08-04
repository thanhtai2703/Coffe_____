import { describe, expect, it } from "vitest";
import { createEnvSchema } from "./env.js";

/** A complete, realistic production environment — the baseline every case mutates. */
const productionEnv = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://rangxay:hunter2hunter2@db.internal:5432/rangxay",
  REDIS_URL: "redis://cache.internal:6379",
  WEB_ORIGIN: "https://rangxay.example",
  JWT_SECRET: "0123456789abcdef0123456789abcdef",
  PAYMENT_WEBHOOK_SECRET: "whsec_live_0123456789",
  REVALIDATE_SECRET: "revalidate_0123456789"
};

function pathsOf(result: ReturnType<ReturnType<typeof createEnvSchema>["safeParse"]>): string[] {
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.path.join("."));
}

describe("createEnvSchema", () => {
  it("boots with no configuration in development", () => {
    const env = createEnvSchema("development").parse({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.DATABASE_URL).toBe("postgres://postgres:dev@localhost:5432/rangxay");
    expect(env.COOKIE_SECURE).toBe(false);
  });

  it("leaves PORT and SERVICE_NAME unset so per-service defaults apply", () => {
    const env = createEnvSchema("development").parse({});

    expect(env.PORT).toBeUndefined();
    expect(env.SERVICE_NAME).toBeUndefined();
  });

  it("accepts an explicit PORT override", () => {
    expect(createEnvSchema("development").parse({ PORT: "8080" }).PORT).toBe(8080);
  });

  it("accepts every known service name", () => {
    expect(createEnvSchema("development").parse({ SERVICE_NAME: "catalog" }).SERVICE_NAME).toBe("catalog");
    expect(createEnvSchema("development").parse({ SERVICE_NAME: "worker" }).SERVICE_NAME).toBe("worker");
  });

  it("rejects a misspelled service name rather than booting the wrong process", () => {
    const result = createEnvSchema("development").safeParse({ SERVICE_NAME: "catalogue" });

    expect(pathsOf(result)).toContain("SERVICE_NAME");
  });

  it("accepts a fully configured production environment", () => {
    const env = createEnvSchema("production").parse(productionEnv);

    expect(env.JWT_SECRET).toBe(productionEnv.JWT_SECRET);
    expect(env.WEB_ORIGIN).toBe("https://rangxay.example");
  });

  it("secures cookies by default in production", () => {
    expect(createEnvSchema("production").parse(productionEnv).COOKIE_SECURE).toBe(true);
  });

  it("refuses to start in production when secrets are absent", () => {
    const result = createEnvSchema("production").safeParse({ NODE_ENV: "production" });

    expect(result.success).toBe(false);
    expect(pathsOf(result)).toEqual(
      expect.arrayContaining([
        "DATABASE_URL",
        "REDIS_URL",
        "WEB_ORIGIN",
        "JWT_SECRET",
        "PAYMENT_WEBHOOK_SECRET",
        "REVALIDATE_SECRET"
      ])
    );
  });

  it.each([
    ["JWT_SECRET", "dev-secret-change-me-dev-secret-change-me"],
    ["PAYMENT_WEBHOOK_SECRET", "whsec_dev_change_me"],
    ["REVALIDATE_SECRET", "dev-revalidate-secret"],
    ["DATABASE_URL", "postgres://postgres:dev@localhost:5432/rangxay"]
  ])("rejects the committed %s placeholder in production", (key, placeholder) => {
    const result = createEnvSchema("production").safeParse({ ...productionEnv, [key]: placeholder });

    expect(result.success).toBe(false);
    expect(pathsOf(result)).toContain(key);
  });

  it("allows those same placeholders in development", () => {
    expect(createEnvSchema("development").safeParse({}).success).toBe(true);
  });

  it("rejects a JWT secret that is too short to sign with", () => {
    const result = createEnvSchema("production").safeParse({ ...productionEnv, JWT_SECRET: "short" });

    expect(pathsOf(result)).toContain("JWT_SECRET");
  });

  // Regression guard: z.coerce.boolean() reads "false" as true.
  it.each([
    ["true", true],
    ["1", true],
    ["false", false],
    ["0", false]
  ])("reads COOKIE_SECURE=%s as %s", (raw, expected) => {
    const env = createEnvSchema("production").parse({ ...productionEnv, COOKIE_SECURE: raw });

    expect(env.COOKIE_SECURE).toBe(expected);
  });

  it("rejects an unparseable COOKIE_SECURE instead of guessing", () => {
    const result = createEnvSchema("production").safeParse({ ...productionEnv, COOKIE_SECURE: "yes" });

    expect(pathsOf(result)).toContain("COOKIE_SECURE");
  });
});
