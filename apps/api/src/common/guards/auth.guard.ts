import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { ErrorCode } from "@rangxay/contracts";
import { DomainError } from "../../lib/domain-error.js";
import { verifyAccessToken } from "../../lib/access-token.js";
import type { RequestWithUser } from "../decorators/current-user.js";

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RequestWithUser & { headers: Record<string, string | undefined> }>();
    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
    const user = token ? verifyAccessToken(token) : undefined;
    if (!user) {
      throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);
    }
    request.user = user;
    return true;
  }
}
