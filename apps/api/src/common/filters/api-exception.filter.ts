import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from "@nestjs/common";
import type { Response } from "express";
import { ErrorCode } from "@rangxay/contracts";
import { DomainError } from "../../lib/domain-error.js";
import { log } from "../../lib/log.js";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ requestId?: string }>();
    const requestId = request.requestId ?? "req_unknown";

    if (exception instanceof DomainError) {
      response.status(exception.status).json({
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details,
          requestId
        }
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      response.status(status).json({
        error: {
          code: status === 404 ? ErrorCode.NOT_FOUND : ErrorCode.VALIDATION_FAILED,
          message: exception.message,
          requestId
        }
      });
      return;
    }

    log.error("unhandled exception", { requestId, error: String(exception) });
    response.status(500).json({
      error: {
        code: ErrorCode.CONFLICT,
        message: "Unexpected server error",
        requestId
      }
    });
  }
}
