import { describe, expect, it } from "vitest";
import { ErrorCode } from "@rangxay/contracts";
import { DomainError } from "./domain-error.js";

describe("DomainError", () => {
  it("carries the shared error code and HTTP status", () => {
    const error = new DomainError(ErrorCode.NOT_FOUND, "Missing", { id: "prd_missing" }, 404);

    expect(error.code).toBe(ErrorCode.NOT_FOUND);
    expect(error.status).toBe(404);
    expect(error.details).toEqual({ id: "prd_missing" });
  });
});
