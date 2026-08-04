import { createService } from "./bootstrap.js";
import { SubscriptionServiceModule } from "./services/subscription.module.js";

await createService("subscription", SubscriptionServiceModule);
