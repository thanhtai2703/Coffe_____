import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AuthUser } from "@rangxay/contracts";

export type RequestWithUser = {
  user?: AuthUser;
};

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<RequestWithUser>();
  return request.user;
});
