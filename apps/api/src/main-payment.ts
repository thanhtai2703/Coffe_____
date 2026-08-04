import { createService } from "./bootstrap.js";
import { PaymentServiceModule } from "./services/payment.module.js";

await createService("payment", PaymentServiceModule);
