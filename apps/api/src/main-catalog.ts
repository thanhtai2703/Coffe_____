import { createService } from "./bootstrap.js";
import { CatalogServiceModule } from "./services/catalog.module.js";

await createService("catalog", CatalogServiceModule);
