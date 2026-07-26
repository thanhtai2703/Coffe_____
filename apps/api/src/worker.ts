import "reflect-metadata";
import { sqlClient as sql } from "./db/client.js";
import { JobQueue } from "./lib/job-queue.js";

const RELEASE_INTERVAL_MS = 60_000;
const queue = new JobQueue();

log("worker started", { jobs: ["release-expired-reservations", "email-consumer"] });

/**
 * Release expired held reservations, then move any order still awaiting
 * payment whose hold just expired to `expired`. Runs every 60s — a periodic
 * sweep is simpler and accurate enough versus one delayed job per reservation.
 */
async function releaseExpired(): Promise<void> {
  const released = await sql.unsafe<Array<{ order_id: string }>>(
    `
    UPDATE inventory_reservations
    SET status = 'released', released_at = now()
    WHERE status = 'held' AND expires_at < now()
    RETURNING order_id
    `
  );
  if (released.length === 0) return;

  const orderIds = [...new Set(released.map((r) => r.order_id))];
  const expired = await sql.unsafe<Array<{ id: string; status: string }>>(
    `
    UPDATE orders
    SET status = 'expired', updated_at = now()
    WHERE id = ANY($1) AND status = 'awaiting_payment'
    RETURNING id, status
    `,
    [orderIds]
  );
  for (const order of expired) {
    await sql.unsafe(
      `INSERT INTO order_events (order_id, type, from_status, to_status, actor_type)
       VALUES ($1, 'expired', 'awaiting_payment', 'expired', 'system')`,
      [order.id]
    );
  }
  log("released expired reservations", { released: released.length, expiredOrders: expired.length });
}

/** Consume side-effect jobs. Emails are stubbed (Resend integration is Phase 4/5). */
async function consumeJobs(): Promise<void> {
  const job = await queue.dequeueBlocking(5);
  if (!job) return;
  switch (job.name) {
    case "send-order-confirmation":
    case "send-payment-failed":
    case "send-refund":
      log("email job", { name: job.name, orderId: job.payload.orderId });
      break;
    case "auto-refund":
      // A cancelled/expired order was paid late → refund automatically.
      log("auto-refund job", { orderId: job.payload.orderId, reason: job.payload.reason });
      break;
    default:
      log("unknown job", { job });
  }
}

let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});

let lastRelease = 0;
(async () => {
  while (!stopping) {
    const now = Date.now();
    if (now - lastRelease >= RELEASE_INTERVAL_MS) {
      lastRelease = now;
      await releaseExpired().catch((err) => log("releaseExpired failed", { error: String(err) }, "error"));
    }
    await consumeJobs().catch((err) => log("consumeJobs failed", { error: String(err) }, "error"));
  }
  await queue.close();
  await sql.end();
  log("worker stopped", {});
})();

function log(message: string, extra: Record<string, unknown>, level = "info") {
  console.log(JSON.stringify({ level, message, ...extra }));
}
