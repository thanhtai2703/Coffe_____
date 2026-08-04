/**
 * The service topology, as plain data — no Nest imports, so `env.ts` can
 * validate SERVICE_NAME against it without pulling the application graph into
 * config (or into the env tests).
 *
 * Every service runs the same codebase against the same database; they differ
 * only in which modules they load and therefore which routes they answer. The
 * module each name maps to lives in `services/registry.ts`.
 */

/** Services that listen on HTTP. `monolith` loads every module — the default. */
export const HTTP_SERVICE_NAMES = [
  "monolith",
  "catalog",
  "identity",
  "cart",
  "order",
  "payment",
  "subscription",
  "admin"
] as const;

export type HttpServiceName = (typeof HTTP_SERVICE_NAMES)[number];

/** Everything that identifies itself in logs, including the port-less worker. */
export const SERVICE_NAMES = [...HTTP_SERVICE_NAMES, "worker"] as const;

export type ServiceName = (typeof SERVICE_NAMES)[number];

/**
 * Local defaults only. A platform that injects PORT (Fly, Railway, Docker)
 * overrides all of these — see resolvePort() in bootstrap.ts. The gateway takes
 * 3001 so the web app's NEXT_PUBLIC_API_URL never has to change.
 */
export const DEFAULT_PORTS: Record<HttpServiceName, number> = {
  monolith: 3001,
  catalog: 3010,
  identity: 3011,
  cart: 3012,
  order: 3013,
  payment: 3014,
  subscription: 3015,
  admin: 3016
};

export function isHttpService(name: ServiceName): name is HttpServiceName {
  return (HTTP_SERVICE_NAMES as readonly string[]).includes(name);
}
