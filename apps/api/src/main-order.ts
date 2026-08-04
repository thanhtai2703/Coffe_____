import { createService } from "./bootstrap.js";
import { OrderServiceModule } from "./services/order.module.js";

await createService("order", OrderServiceModule);
