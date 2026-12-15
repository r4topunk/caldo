import { describe, expect, it } from "vitest";
import {
  isClosing,
  isStalled,
  monthOf,
  objectiveRef,
  parseObjectiveRef,
  resolvePeriod,
  validateObjectiveTitle,
} from "./objective";

describe("objective refs", () => {
  it("renders <PROJECT>-O<n>", () => {
    expect(objectiveRef("solar", 1)).toBe("SOLAR-O1");
  });

  it("parses any case and rejects card refs and bad numbers", () => {
    expect(parseObjectiveRef("solar-o2")).toEqual({ slug: "solar", number: 2 });
    expect(parseObjectiveRef("GROVE-SWAP-O10")).toEqual({ slug: "GROVE-SWAP", number: 10 });
    expect(parseObjectiveRef("SOLAR-2")).toBeNull();
    expect(parseObjectiveRef("SOLAR-O0")).toBeNull();
    expect(parseObjectiveRef("SOLAR-O99999999999")).toBeNull();
  });
});

describe("period", () => {
  it("monthOf gives the first and last day of the calendar month", () => {
    expect(monthOf("2026-12-07")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(monthOf("2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });

  it("defaults to the month of today; a start alone ends with its month", () => {
    expect(resolvePeriod({}, "2026-11-30")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(resolvePeriod({ periodStart: "2026-12-07" }, "2026-11-30")).toEqual({
      start: "2026-12-07",
      end: "2026-12-31",
    });
    expect(resolvePeriod({ periodEnd: "2026-11-15" }, "2026-11-10")).toEqual({
      start: "2026-11-01",
      end: "2026-11-15",
    });
  });

  it("rejects an end before the start and bad days", () => {
    expect(() => resolvePeriod({ periodStart: "2026-12-10", periodEnd: "2026-12-01" }, "2026-11-30")).toThrow(
      /period_end/,
    );
    expect(() => resolvePeriod({ periodStart: "2026-02-30" }, "2026-11-30")).toThrow(/Invalid period_start/);
  });
});

describe("rules", () => {
  it("title is 3-120 characters, trimmed", () => {
    expect(validateObjectiveTitle("  Stake 8k → 10k ")).toBe("Stake 8k → 10k");
    expect(() => validateObjectiveTitle("ab")).toThrow();
    expect(() => validateObjectiveTitle("x".repeat(121))).toThrow();
  });

  it("closes from its last day on, only while active", () => {
    expect(isClosing({ status: "active", periodEnd: "2026-11-30" }, "2026-11-29")).toBe(false);
    expect(isClosing({ status: "active", periodEnd: "2026-11-30" }, "2026-11-30")).toBe(true);
    expect(isClosing({ status: "active", periodEnd: "2026-11-30" }, "2026-12-02")).toBe(true);
    expect(isClosing({ status: "closed", periodEnd: "2026-11-30" }, "2026-12-02")).toBe(false);
  });

  it("is stalled after 7 idle days, only while active", () => {
    expect(isStalled("active", 6)).toBe(false);
    expect(isStalled("active", 7)).toBe(true);
    expect(isStalled("closed", 30)).toBe(false);
  });
});
