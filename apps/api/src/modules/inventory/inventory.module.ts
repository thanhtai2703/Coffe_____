import { Module } from "@nestjs/common";
import { CommerceDataModule } from "../commerce-data/commerce-data.module.js";

/**
 * The reservation logic lives in InventoryRepository, provided by
 * CommerceDataModule so order + payment can share one instance.
 */
@Module({
  imports: [CommerceDataModule],
  exports: [CommerceDataModule]
})
export class InventoryModule {}
