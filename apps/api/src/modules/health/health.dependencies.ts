/** What a service needs before it can serve traffic. */
export type HealthDependency = "database" | "redis";

export const HEALTH_DEPENDENCIES = Symbol("HEALTH_DEPENDENCIES");
