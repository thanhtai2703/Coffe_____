import { CanActivate, ExecutionContext, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ErrorCode, hasPermission, type Permission } from "@rangxay/contracts";
import { verifyAccessToken } from "../../lib/access-token.js";
import { DomainError } from "../../lib/domain-error.js";
import type { RequestWithUser } from "../decorators/current-user.js";

export const PERMISSION_KEY = "required_permission";

/** @RequirePermission('orders.refund') — enforced by PermissionGuard. */
export const RequirePermission = (permission: Permission) => SetMetadata(PERMISSION_KEY, permission);

/**
 * Backend permission enforcement. Hiding a button in the UI is UX, not
 * security — this guard is the real boundary. Every admin mutation is gated
 * here, so a raw API call with a `staff` token to an owner-only endpoint 403s.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithUser & { headers: Record<string, string | undefined> }>();
    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    const user = token ? verifyAccessToken(token) : undefined;

    if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);
    request.user = user;

    // A staff/owner role is required to reach any admin route at all.
    if (user.role !== "staff" && user.role !== "owner") {
      throw new DomainError(ErrorCode.FORBIDDEN, "Staff access required", undefined, 403);
    }

    const required = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass()
    ]);
    if (required && !hasPermission(user.role, required)) {
      throw new DomainError(ErrorCode.FORBIDDEN, "You do not have permission for this action", { required }, 403);
    }
    return true;
  }
}
