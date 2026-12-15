import { describe, expect, it } from "vitest";
import { CaldoError } from "./errors";
import {
  addDays,
  businessDaysBetween,
  dayIn,
  isBusinessDay,
  isIsoDay,
  isSize,
  isStale,
  SIZE_LABELS,
  SIZES,
  todayIn,
} from "./size";

const TZ = "America/Sao_Paulo";

describe("sizes", () => {
  it("enum and PT-BR labels", () => {
    expect(SIZES).toEqual(["small", "medium", "large"]);
    expect(SIZE_LABELS).toEqual({ small: "Pequena", medium: "Média", large: "Grande" });
    expect(isSize("medium")).toBe(true);
    expect(isSize("xl")).toBe(false);
  });
});

describe("todayIn / dayIn", () => {
  it("uses the org timezone", () => {
    const instant = new Date("2026-11-11T01:30:00.000Z");
    expect(todayIn(TZ, instant)).toBe("2026-11-10");
    expect(todayIn("UTC", instant)).toBe("2026-11-11");
    expect(dayIn(TZ, new Date("2026-11-10T03:00:00.000Z"))).toBe("2026-11-10");
  });

  it("rejects an unknown timezone", () => {
    expect(() => todayIn("Mars/Base", new Date())).toThrow(CaldoError);
  });
});

describe("day helpers", () => {
  it("validates days", () => {
    expect(isIsoDay("2026-11-10")).toBe(true);
    expect(isIsoDay("2026-02-29")).toBe(false);
    expect(isIsoDay("2028-02-29")).toBe(true);
    expect(isIsoDay("10/11/2026")).toBe(false);
  });

  it("adds days across months", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("weekends are not business days", () => {
    expect(isBusinessDay("2026-11-13")).toBe(true); // Friday
    expect(isBusinessDay("2026-11-14")).toBe(false); // Saturday
    expect(isBusinessDay("2026-11-15")).toBe(false); // Sunday
    expect(isBusinessDay("2026-11-16")).toBe(true); // Monday
  });
});

describe("businessDaysBetween (both ends excluded)", () => {
  it.each([
    ["2026-11-09", "2026-11-09", 0], // same day
    ["2026-11-09", "2026-11-10", 0], // Mon → Tue
    ["2026-11-09", "2026-11-12", 2], // Mon → Thu: Tue, Wed
    ["2026-11-09", "2026-11-13", 3], // Mon → Fri
    ["2026-11-13", "2026-11-16", 0], // Fri → Mon: only the weekend between
    ["2026-11-13", "2026-11-17", 1], // Fri → Tue: Mon
    ["2026-11-12", "2026-11-18", 3], // Thu → Wed: Fri, Mon, Tue
    ["2026-11-10", "2026-11-09", 0], // reversed
  ])("%s → %s = %i", (from, to, expected) => {
    expect(businessDaysBetween(from, to)).toBe(expected);
  });
});

describe("isStale", () => {
  const monday = new Date("2026-11-09T15:00:00.000Z");

  it("Monday's last event with stale_days 3 is not stale on Thursday", () => {
    expect(isStale(monday, new Date("2026-11-12T15:00:00.000Z"), TZ, 3)).toBe(false);
  });

  it("is stale on Friday", () => {
    expect(isStale(monday, new Date("2026-11-13T15:00:00.000Z"), TZ, 3)).toBe(true);
  });

  it("weekends do not count", () => {
    const thursday = new Date("2026-11-12T15:00:00.000Z");
    expect(isStale(thursday, new Date("2026-11-17T15:00:00.000Z"), TZ, 3)).toBe(false); // Tue
    expect(isStale(thursday, new Date("2026-11-18T15:00:00.000Z"), TZ, 3)).toBe(true); // Wed
  });

  it("days are taken in the org timezone", () => {
    // 01:00 UTC Tuesday is still Monday evening in São Paulo.
    const lateMonday = new Date("2026-11-10T01:00:00.000Z");
    expect(isStale(lateMonday, new Date("2026-11-13T15:00:00.000Z"), TZ, 3)).toBe(true);
    expect(isStale(lateMonday, new Date("2026-11-13T15:00:00.000Z"), "UTC", 3)).toBe(false);
  });
});
