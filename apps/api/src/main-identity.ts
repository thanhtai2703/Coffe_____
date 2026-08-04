import { createService } from "./bootstrap.js";
import { IdentityServiceModule } from "./services/identity.module.js";

await createService("identity", IdentityServiceModule);
