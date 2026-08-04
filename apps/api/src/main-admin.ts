import { createService } from "./bootstrap.js";
import { AdminServiceModule } from "./services/admin.module.js";

await createService("admin", AdminServiceModule);
