import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@rangxay/contracts";
import { CurrentUser } from "../../common/decorators/current-user.js";
import { AuthGuard } from "../../common/guards/auth.guard.js";
import { AddressesService } from "./addresses.service.js";

@Controller("addresses")
@UseGuards(AuthGuard)
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser | undefined) {
    return this.addresses.list(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser | undefined, @Body() body: unknown) {
    return this.addresses.create(user, body);
  }

  @Patch(":id")
  update(@CurrentUser() user: AuthUser | undefined, @Param("id") addressId: string, @Body() body: unknown) {
    return this.addresses.update(user, addressId, body);
  }

  @Delete(":id")
  delete(@CurrentUser() user: AuthUser | undefined, @Param("id") addressId: string) {
    return this.addresses.delete(user, addressId);
  }
}
