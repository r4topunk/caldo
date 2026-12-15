/**
 * Rules about open cards shared by every screen and tool (sidebar, Meu dia, Projeto, Cards,
 * attention, check_in): which statuses are open, when a doing card is stale, when a wait is overdue.
 * Pure; days are `YYYY-MM-DD` in the organization's timezone.
 */
import { addDays, businessDaysBetween, dayIn } from "./size";
import type { Status } from "./status";

/** Statuses that count as open. */
export const OPEN_STATUSES = ["inbox", "todo", "doing", "waiting"] as const satisfies readonly Status[];

/** Calendar days from `from` to `to`; 0 when `to` <= `from`. */
export function calendarDaysBetween(from: string, to: string): number {
  let n = 0;
  for (let day = from; day < to; day = addDays(day, 1)) n += 1;
  return n;
}

/** Whole business days between the day of the last event (org timezone) and today. */
export function idleBusinessDays(timezone: string, lastEventAt: Date, today: string): number {
  return businessDaysBetween(dayIn(timezone, lastEventAt), today);
}

/** A doing card is stale when it was idle for at least `staleDays` business days: the idle days, else null. */
export function staleIdleDays(
  card: { status: Status },
  timezone: string,
  lastEventAt: Date,
  today: string,
  staleDays: number,
): number | null {
  if (card.status !== "doing") return null;
  const idle = idleBusinessDays(timezone, lastEventAt, today);
  return idle >= staleDays ? idle : null;
}

/** A waiting card is overdue from its `recheck_on` day on: the calendar days past it, else null. */
export function overdueDays(card: { status: Status; recheckOn: string | null }, today: string): number | null {
  if (card.status !== "waiting" || !card.recheckOn || card.recheckOn > today) return null;
  return calendarDaysBetween(card.recheckOn, today);
}

/**
 * Latest day whose last event makes a doing card stale today (the SQL form of `staleIdleDays`):
 * at least `staleDays` business days strictly between that day and today.
 */
export function staleCutoffDay(today: string, staleDays: number): string {
  let day = addDays(today, -1);
  while (businessDaysBetween(day, today) < staleDays) day = addDays(day, -1);
  return day;
}
