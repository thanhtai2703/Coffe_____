import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ApiExceptionFilter } from "./common/filters/api-exception.filter.js";
import { RequestIdInterceptor } from "./common/interceptors/request-id.interceptor.js";
import { env } from "./config/env.js";
import { AppModule } from "./app.module.js";

const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });

app.setGlobalPrefix("v1");
app.useGlobalFilters(new ApiExceptionFilter());
app.useGlobalInterceptors(new RequestIdInterceptor());
app.enableCors({
  origin: env.WEB_ORIGIN,
  credentials: true
});

await app.listen(env.PORT);

console.log(
  JSON.stringify({
    level: "info",
    message: "api started",
    port: env.PORT
  })
);
