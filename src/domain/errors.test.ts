import { describe, expect, it } from "vitest";
import { CaldoError, forbidden, isCaldoError, missingFields, notFound } from "./errors";

describe("CaldoError", () => {
  it("serializes to the spec's shape", () => {
    const error = missingFields("To move to waiting, missing: recheck_on", ["recheck_on"]);
    expect(JSON.stringify(error)).toBe(
      '{"code":"missing_fields","message":"To move to waiting, missing: recheck_on","missing":["recheck_on"]}',
    );
  });

  it("omits missing when absent", () => {
    expect(forbidden().toJSON()).toEqual({
      code: "forbidden",
      message: "You do not have permission for this action.",
    });
    expect(Object.keys(notFound().toJSON())).toEqual(["code", "message"]);
  });

  it("is an Error and is recognized", () => {
    const error = new CaldoError("invalid_value", "x");
    expect(error).toBeInstanceOf(Error);
    expect(isCaldoError(error)).toBe(true);
    expect(isCaldoError(new Error("x"))).toBe(false);
  });
});
