/**
 * Card size (P10) and calendar helpers in the organization's timezone.
 * Every helper takes the current instant as a parameter: nothing here reads the clock.
 */
import { invalidValue } from "./errors";

export const SIZES = ["small", "medium", "large"] as const;
export type Size = (typeof SIZES)[number];

/** PT-BR labels for the UI event detail (components/feed/format.ts); the UI words, in each language, live in components/feed/words.ts. */
export const SIZE_LABELS: Record<Size, string> = {
  small: "Pequena",
  medium: "Média",
  large: "Grande",
};

/** The size rule the agent uses to propose a size when closing (agent rule 8). */
export const SIZE_HINTS: Record<Size, string> = {
  small: "up to one hour",
  medium: "up to one day",
  large: "more than one day, or involves other people",
};

export function isSize(value: unknown): value is Size {
  return typeof value === "string" && (SIZES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------- days

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written as `YYYY-MM-DD`. */
export function isIsoDay(value: string): boolean {
  const m = DAY_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
  );
}

function assertDay(value: string): void {
  if (!isIsoDay(value)) throw invalidValue(`Invalid date: ${value}. Use the format YYYY-MM-DD.`);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    } catch {
      throw invalidValue(`Invalid time zone: ${timezone}.`);
    }
    formatters.set(timezone, f);
  }
  return f;
}

/** Calendar day (`YYYY-MM-DD`) of an instant in a timezone. */
export function dayIn(timezone: string, instant: Date): string {
  const parts = formatterFor(timezone).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Today (`YYYY-MM-DD`) in the organization's timezone, given the current instant. */
export function todayIn(timezone: string, now: Date): string {
  return dayIn(timezone, now);
}

function dayToUtc(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function utcToDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Adds (or subtracts) calendar days to a `YYYY-MM-DD` day. */
export function addDays(day: string, days: number): string {
  assertDay(day);
  const date = dayToUtc(day);
  date.setUTCDate(date.getUTCDate() + days);
  return utcToDay(date);
}

/** Saturday and Sunday are the only non-business days (holidays are not skipped). */
export function isBusinessDay(day: string): boolean {
  assertDay(day);
  const weekday = dayToUtc(day).getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

/**
 * Number of business days strictly between two days (both excluded).
 * `from` Monday and `to` Thursday gives 2 (Tuesday, Wednesday). Returns 0 when `to` <= `from`.
 */
export function businessDaysBetween(from: string, to: string): number {
  assertDay(from);
  assertDay(to);
  let count = 0;
  for (let day = addDays(from, 1); day < to; day = addDays(day, 1)) {
    if (isBusinessDay(day)) count += 1;
  }
  return count;
}

/**
 * Stale detection for `check_in` section 5: a `doing` card is stale when at least `staleDays`
 * whole business days passed, in the org timezone, between the day of its last event and today.
 * Last event on Monday with `staleDays = 3` becomes stale on Friday.
 */
export function isStale(
  lastEventAt: Date,
  now: Date,
  timezone: string,
  staleDays: number,
): boolean {
  return businessDaysBetween(dayIn(timezone, lastEventAt), todayIn(timezone, now)) >= staleDays;
}
