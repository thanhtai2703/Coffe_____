import { env } from "../config/env.js";

type Fields = Record<string, unknown>;

/**
 * Structured JSON logging with the emitting service stamped on every line.
 * Once eight processes share one log stream, an unlabelled line is nearly
 * useless — so the service name is not optional and not per-call.
 *
 * Seeded from SERVICE_NAME so anything logged before bootstrap runs is still
 * attributed; createService() overwrites it with the name it was given.
 */
let service: string = env.SERVICE_NAME ?? "monolith";

export function setServiceName(name: string): void {
  service = name;
}

/** The name this process is running as — also reported by /v1/health. */
export function serviceName(): string {
  return service;
}

function emit(level: "info" | "warn" | "error", message: string, fields: Fields): void {
  const line = JSON.stringify({
    level,
    service,
    time: new Date().toISOString(),
    message,
    ...fields
  });
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const log = {
  info: (message: string, fields: Fields = {}) => emit("info", message, fields),
  warn: (message: string, fields: Fields = {}) => emit("warn", message, fields),
  error: (message: string, fields: Fields = {}) => emit("error", message, fields)
};
