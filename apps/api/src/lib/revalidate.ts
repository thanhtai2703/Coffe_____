import { env } from "../config/env.js";

/**
 * Ask the Next.js app to revalidate an ISR cache tag after an admin edit, so
 * public PDP/PLP pages reflect the change (mechanism built in Phase 1).
 * Best-effort: never fail an admin write because revalidation is unreachable.
 */
export async function revalidateTag(tag: string): Promise<void> {
  try {
    await fetch(`${env.WEB_ORIGIN}/api/revalidate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tag, secret: env.REVALIDATE_SECRET })
    });
  } catch (err) {
    console.error(JSON.stringify({ level: "warn", message: "revalidate failed", tag, error: String(err) }));
  }
}
