import { createService } from "./bootstrap.js";
import { CartServiceModule } from "./services/cart.module.js";

await createService("cart", CartServiceModule);
