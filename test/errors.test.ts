import { describe, expect, it } from "vitest";
import { errorFromResponse } from "../src/errors.js";

const h = (o: Record<string, string> = {}) => new Headers(o);

describe("errorFromResponse", () => {
  it("reads the SMS API shape", () => {
    const e = errorFromResponse(422, { error: { code: "validation_failed", message: '"to" must be a mobile number.', field: "to", request_id: "req_1" } });
    expect(e.code).toBe("validation_failed");
    expect(e.field).toBe("to");
    expect(e.requestId).toBe("req_1");
    expect(e.message).toContain("mobile number");
    expect(e.isValidation).toBe(true);
  });

  it("reads Loyalty field errors", () => {
    const e = errorFromResponse(400, { status: "error", errors: { phone: ["Enter a valid phone number."] } }, h({ "x-request-id": "req_9" }));
    expect(e.code).toBe("validation_failed");
    expect(e.field).toBe("phone");
    expect(e.message).toBe("phone: Enter a valid phone number.");
    expect(e.requestId).toBe("req_9");
  });

  it("reads Loyalty coded errors and auth errors", () => {
    expect(errorFromResponse(400, { status: "error", error_code: "redemption_invalid_pin", message: "Wrong PIN" }).code).toBe("redemption_invalid_pin");
    const auth = errorFromResponse(403, { detail: "Test keys are not supported." });
    expect(auth.code).toBe("forbidden");
    expect(auth.message).toBe("Test keys are not supported.");
  });

  it("reads Wallet errors and issues", () => {
    const e = errorFromResponse(404, { error: "No local wallet found for this customer" });
    expect(e.code).toBe("not_found");
    expect(e.message).toBe("No local wallet found for this customer");
    const v = errorFromResponse(422, { error: "Validation failed", issues: [{ path: ["phone"], message: "Required" }] });
    expect(v.code).toBe("validation_failed");
    expect(v.field).toBe("phone");
  });

  it("falls back on the status for unknown bodies", () => {
    expect(errorFromResponse(401, undefined).code).toBe("unauthorized");
    expect(errorFromResponse(409, "conflict!").message).toBe("conflict!");
    expect(errorFromResponse(500, {}).code).toBe("server_error");
    expect(errorFromResponse(418, {}).code).toBe("unexpected_response");
  });

  it("parses Retry-After into milliseconds", () => {
    const e = errorFromResponse(429, { error: { code: "rate_limited", message: "x" } }, h({ "retry-after": "7" }));
    expect(e.retryAfterMs).toBe(7000);
    expect(e.isRetryable).toBe(true);
  });
});
