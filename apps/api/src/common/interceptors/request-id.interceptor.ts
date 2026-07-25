import { randomUUID } from "node:crypto";
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable, tap } from "rxjs";

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { requestId?: string }>();
    const response = http.getResponse<Response>();
    const header = request.headers["x-request-id"];
    const requestId =
      typeof header === "string"
        ? header
        : Array.isArray(header) && header[0]
          ? header[0]
          : `req_${randomUUID()}`;

    request.requestId = requestId;
    response.setHeader("x-request-id", requestId);

    const startedAt = Date.now();
    return next.handle().pipe(
      tap(() => {
        console.log(
          JSON.stringify({
            level: "info",
            requestId,
            method: request.method,
            path: request.path,
            statusCode: response.statusCode,
            durationMs: Date.now() - startedAt
          })
        );
      })
    );
  }
}
