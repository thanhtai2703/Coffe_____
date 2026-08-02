import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { sqlClient as sql } from "./db/client.js";
import { JobQueue } from "./lib/job-queue.js";
import { SubscriptionBillingService } from "./modules/subscription/subscription-billing.service.js";

const RELEASE_INTERVAL_MS = 60_000;
const SUBSCRIPTION_INTERVAL_MS = 60 * 60 * 1000; // hourly, so failures surface early

const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
const billing = app.get(SubscriptionBillingService);
const queue = new JobQueue();

log("worker started", { jobs: ["release-expired-reservations", "process-due-subscriptions", "email-consumer"] });

async function releaseExpired(): Promise<void> {
  const released = await sql.unsafe<Array<{ order_id: string }>>(
    `UPDATE inventory_reservations SET status = 'released', released_at = now()
     WHERE status = 'held' AND expires_at < now() RETURNING order_id`
  );
  if (released.length === 0) return;
  const orderIds = [...new Set(released.map((r) => r.order_id))];
  const expired = await sql.unsafe<Array<{ id: string }>>(
    `UPDATE orders SET status = 'expired', updated_at = now()
     WHERE id = ANY($1) AND status = 'awaiting_payment' RETURNING id`,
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

/**
 * Two idempotency layers protect recurring billing: this loop and the
 * per-cycle UNIQUE(subscription_id, cycle_number) claim inside processCycle.
 */
async function processSubscriptions(): Promise<void> {
  const results = await billing.processDue(100);
  if (results.length > 0) {
    log("processed due subscriptions", {
      count: results.length,
      outcomes: results.map((r) => r.outcome.result)
    });
  }
}

async function consumeJobs(): Promise<void> {
  const job = await queue.dequeueBlocking(5);
  if (!job) return;
  switch (job.name) {
    case "send-order-confirmation":
    case "send-payment-failed":
    case "send-refund":
      log("email job", { name: job.name, ...job.payload });
      break;
    case "auto-refund":
      log("auto-refund job", { ...job.payload });
      break;
    default:
      log("unknown job", { job });
  }
}

let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

let lastRelease = 0;
let lastSubscriptions = 0;
(async () => {
  while (!stopping) {
    const now = Date.now();
    if (now - lastRelease >= RELEASE_INTERVAL_MS) {
      lastRelease = now;
      await releaseExpired().catch((err) => log("releaseExpired failed", { error: String(err) }, "error"));
    }
    if (now - lastSubscriptions >= SUBSCRIPTION_INTERVAL_MS) {
      lastSubscriptions = now;
      await processSubscriptions().catch((err) => log("processSubscriptions failed", { error: String(err) }, "error"));
    }
    await consumeJobs().catch((err) => log("consumeJobs failed", { error: String(err) }, "error"));
  }
  await queue.close();
  await app.close();
  await sql.end();
  log("worker stopped", {});
})();

function log(message: string, extra: Record<string, unknown>, level = "info") {
  console.log(JSON.stringify({ level, message, ...extra }));
}
