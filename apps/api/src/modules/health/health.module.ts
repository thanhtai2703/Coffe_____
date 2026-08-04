import { type DynamicModule, Module } from "@nestjs/common";
import { HEALTH_DEPENDENCIES, type HealthDependency } from "./health.dependencies.js";
import { HealthController } from "./health.controller.js";

@Module({})
export class HealthModule {
  /**
   * Declare only the dependencies this service actually uses. A catalog service
   * reporting 503 because Redis is down would be pulled out of rotation over a
   * dependency it never touches — the failure has to be scoped to the service
   * that would really stop working.
   */
  static forService(dependencies: readonly HealthDependency[]): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [{ provide: HEALTH_DEPENDENCIES, useValue: dependencies }]
    };
  }
}
