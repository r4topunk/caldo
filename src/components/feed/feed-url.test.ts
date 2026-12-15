import { describe, expect, it } from "vitest";
import { feedUrl, parseFeedParams, stepDates, withPeriod } from "./feed-url";

describe("feed URL date", () => {
  it("parses a valid date and keeps it in the URL", () => {
    const s = parseFeedParams({ period: "week", date: "2026-11-06" });
    expect(s).toEqual({ period: "week", projects: [], people: [], date: "2026-11-06" });
    expect(feedUrl(s)).toBe("/feed?view=cards&period=week&date=2026-11-06");
    expect(parseFeedParams({ date: "2026-13-40" })).toEqual({ period: "day", projects: [], people: [] });
    expect(parseFeedParams({ date: "ontem" })).not.toHaveProperty("date");
  });
});

describe("stepDates", () => {
  const today = "2026-11-12"; // Thursday

  it("steps a day back and forward, never past today", () => {
    expect(stepDates("day", today, today)).toEqual({ prev: "2026-11-11", next: null });
    expect(stepDates("day", "2026-11-11", today)).toEqual({ prev: "2026-11-10", next: undefined });
    expect(stepDates("day", "2026-11-09", today)).toEqual({ prev: "2026-11-08", next: "2026-11-10" });
  });

  it("steps whole weeks: back to the previous Sunday, forward to the next Sunday or today", () => {
    // This week (Mon 11-09 .. Thu 11-12): previous is the week ending Sunday 11-08.
    expect(stepDates("week", today, today)).toEqual({ prev: "2026-11-08", next: null });
    // Last week (ends Sunday 11-08): next is this week, which ends today.
    expect(stepDates("week", "2026-11-08", today)).toEqual({ prev: "2026-11-01", next: undefined });
    // Two weeks ago, from a mid-week date: next is last week's Sunday.
    expect(stepDates("week", "2026-10-28", today)).toEqual({ prev: "2026-10-25", next: "2026-11-08" });
  });
});

describe("withPeriod (Dia/Semana toggle)", () => {
  const today = "2026-11-12"; // Thursday
  const base = { projects: [], people: [] };

  it("a past day becomes its whole week, ending on Sunday", () => {
    const out = withPeriod({ ...base, period: "day", date: "2026-11-03" }, "week", today);
    expect(feedUrl(out)).toBe("/feed?view=cards&period=week&date=2026-11-08");
  });

  it("a day of the current week becomes this week (no date)", () => {
    expect(withPeriod({ ...base, period: "day", date: "2026-11-10" }, "week", today)).toEqual({
      ...base,
      period: "week",
    });
  });

  it("a past week becomes its Friday, not the Sunday; this week becomes today", () => {
    expect(withPeriod({ ...base, period: "week", date: "2026-11-08" }, "day", today).date).toBe("2026-11-06");
    expect(withPeriod({ ...base, period: "week" }, "day", today)).toEqual({ ...base, period: "day" });
  });

  it("keeps the state when the period does not change", () => {
    const s = { ...base, period: "day" as const, date: "2026-11-03" };
    expect(withPeriod(s, "day", today)).toEqual(s);
  });
});
