import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().default("postgres://postgres:dev@localhost:5432/rangxay"),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  PORT: z.coerce.number().default(3001),
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  JWT_SECRET: z.string().min(32).default("dev-secret-change-me-dev-secret-change-me"),
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default("whsec_dev_change_me"),
  REVALIDATE_SECRET: z.string().default("dev-revalidate-secret"),
  COOKIE_SECURE: z.coerce.boolean().default(false)
});

export const env = envSchema.parse(process.env);
