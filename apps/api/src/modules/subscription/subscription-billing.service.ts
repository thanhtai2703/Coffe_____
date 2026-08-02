import { Injectable } from "@nestjs/common";
import { Clock } from "../../lib/clock.js";
import { SubscriptionCycleService, type CycleOutcome } from "./subscription-cycle.service.js";
import { SubscriptionRepository } from "./subscription.repository.js";

/**
 * The cron entrypoint. Finds due subscriptions and processes each cycle. Each
 * subscription is processed independently so one failure never blocks the rest.
 * Safe to run twice concurrently: the per-cycle UNIQUE claim guarantees one order.
 */
@Injectable()
export class SubscriptionBillingService {
  constructor(
    private readonly subs: SubscriptionRepository,
    private readonly cycles: SubscriptionCycleService,
    private readonly clock: Clock
  ) {}

  async processDue(limit = 100): Promise<Array<{ subscriptionId: string; cycleNumber: number; outcome: CycleOutcome }>> {
    const due = await this.subs.listDue(this.clock.now(), limit);
    const results: Array<{ subscriptionId: string; cycleNumber: number; outcome: CycleOutcome }> = [];
    for (const sub of due) {
      const cycleNumber = sub.current_cycle + 1;
      try {
        const outcome = await this.cycles.processCycle(sub.id, cycleNumber);
        results.push({ subscriptionId: sub.id, cycleNumber, outcome });
      } catch (err) {
        results.push({ subscriptionId: sub.id, cycleNumber, outcome: { result: "failed", failureCode: String(err) } });
      }
    }
    return results;
  }
}
