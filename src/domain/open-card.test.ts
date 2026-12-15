import { describe, expect, it } from "vitest";
import { calendarDaysBetween, OPEN_STATUSES, overdueDays, staleCutoffDay, staleIdleDays } from "./open-card";

const TZ = "America/Sao_Paulo";

describe("open card rules", () => {
  it("open statuses leave done and discarded out", () => {
    expect(OPEN_STATUSES).toEqual(["inbox", "todo", "doing", "waiting"]);
  });

  it("calendarDaysBetween counts whole days, 0 when not after", () => {
    expect(calendarDaysBetween("2026-11-08", "2026-11-10")).toBe(2);
    expect(calendarDaysBetween("2026-11-10", "2026-11-10")).toBe(0);
    expect(calendarDaysBetween("2026-11-11", "2026-11-10")).toBe(0);
  });

  it("a doing card idle on Monday is stale on Friday with 3 stale days", () => {
    const monday = new Date("2026-11-09T15:00:00Z");
    expect(staleIdleDays({ status: "doing" }, TZ, monday, "2026-11-12", 3)).toBeNull();
    expect(staleIdleDays({ status: "doing" }, TZ, monday, "2026-11-13", 3)).toBe(3);
    expect(staleIdleDays({ status: "todo" }, TZ, monday, "2026-11-13", 3)).toBeNull();
  });

  it("a wait is overdue from its recheck day on", () => {
    expect(overdueDays({ status: "waiting", recheckOn: "2026-11-10" }, "2026-11-10")).toBe(0);
    expect(overdueDays({ status: "waiting", recheckOn: "2026-11-08" }, "2026-11-10")).toBe(2);
    expect(overdueDays({ status: "waiting", recheckOn: "2026-11-11" }, "2026-11-10")).toBeNull();
    expect(overdueDays({ status: "waiting", recheckOn: null }, "2026-11-10")).toBeNull();
    expect(overdueDays({ status: "doing", recheckOn: "2026-11-08" }, "2026-11-10")).toBeNull();
  });

  it("staleCutoffDay agrees with staleIdleDays", () => {
    expect(staleCutoffDay("2026-11-13", 3)).toBe("2026-11-09");
    const atNoon = (day: string) => new Date(`${day}T15:00:00Z`);
    expect(staleIdleDays({ status: "doing" }, TZ, atNoon("2026-11-09"), "2026-11-13", 3)).not.toBeNull();
    expect(staleIdleDays({ status: "doing" }, TZ, atNoon("2026-11-10"), "2026-11-13", 3)).toBeNull();
  });
});
