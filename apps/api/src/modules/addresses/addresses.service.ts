import { Injectable } from "@nestjs/common";
import { addressPatchSchema, addressSchema, ErrorCode, type AuthUser } from "@rangxay/contracts";
import { ulid } from "ulid";
import { DomainError } from "../../lib/domain-error.js";
import { AddressesRepository } from "./addresses.repository.js";

@Injectable()
export class AddressesService {
  constructor(private readonly addresses: AddressesRepository) {}

  list(user: AuthUser | undefined) {
    return this.addresses.list(requireUser(user).id);
  }

  create(user: AuthUser | undefined, body: unknown) {
    return this.addresses.create(requireUser(user).id, id("adr"), addressSchema.parse(body));
  }

  async update(user: AuthUser | undefined, addressId: string, body: unknown) {
    const address = await this.addresses.update(requireUser(user).id, addressId, addressPatchSchema.parse(body));
    if (!address) throw new DomainError(ErrorCode.NOT_FOUND, "Address not found", { addressId }, 404);
    return address;
  }

  async delete(user: AuthUser | undefined, addressId: string) {
    await this.addresses.delete(requireUser(user).id, addressId);
    return { ok: true };
  }
}

function requireUser(user: AuthUser | undefined) {
  if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);
  return user;
}

function id(prefix: string) {
  return `${prefix}_${ulid().toLowerCase()}`;
}
