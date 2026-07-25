import { Module } from "@nestjs/common";
import { AddressesController } from "./addresses.controller.js";
import { AddressesRepository } from "./addresses.repository.js";
import { AddressesService } from "./addresses.service.js";

@Module({
  controllers: [AddressesController],
  providers: [AddressesRepository, AddressesService]
})
export class AddressesModule {}
