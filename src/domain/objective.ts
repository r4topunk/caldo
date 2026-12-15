/**
 * Objective rules (spec "Objectives"). Pure: refs, the default period, title and period checks,
 * the closing and stalled rules. Days are `YYYY-MM-DD` in the organization's timezone.
 */
import { invalidValue } from "./errors";
import { addDays, isIsoDay } from "./size";
import { calendarDaysBetween } from "./open-card";

export const OBJECTIVE_STATUSES = ["active", "closed"] as const;
export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export const OBJECTIVE_OUTCOMES = ["met", "partial", "missed", "dropped"] as const;
export type ObjectiveOutcome = (typeof OBJECTIVE_OUTCOMES)[number];

export const OBJECTIVE_TITLE_MIN = 3;
export const OBJECTIVE_TITLE_MAX = 120;

/** An active objective with no event on its linked cards for this many days is stalled ("parado"). */
export const OBJECTIVE_STALLED_DAYS = 7;

/** Default window of `review_objectives`: the last 14 days, today included. */
export const OBJECTIVE_REVIEW_DAYS = 14;

/** Largest value of a Postgres int4, the type of `objective.number`. */
const MAX_NUMBER = 2_147_483_647;

/** Public objective reference: `{PROJECT_SLUG}-O{number}` (e.g. SOLAR-O1). */
export function objectiveRef(projectSlug: string, number: number): string {
  return `${projectSlug.toUpperCase()}-O${number}`;
}

/** Splits a typed objective ref ("solar-o2", any case) into slug and number, or null. */
export function parseObjectiveRef(ref: string): { slug: string; number: number } | null {
  const match = /^(.+)-[Oo](\d+)$/.exec(ref.trim());
  if (!match) return null;
  const number = Number(match[2]);
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_NUMBER) return null;
  return { slug: match[1], number };
}

/** First and last day of the calendar month of `day`. */
export function monthOf(day: string): { start: string; end: string } {
  const start = `${day.slice(0, 7)}-01`;
  const nextMonth = addDays(start, 32).slice(0, 7);
  return { start, end: addDays(`${nextMonth}-01`, -1) };
}

/**
 * The period of a new objective: by default the calendar month of today; a given start without an
 * end ends with the start's month. `invalid_value` for a bad day or an end before the start.
 */
export function resolvePeriod(
  input: { periodStart?: string; periodEnd?: string },
  today: string,
): { start: string; end: string } {
  for (const [field, value] of [
    ["period_start", input.periodStart],
    ["period_end", input.periodEnd],
  ] as const) {
    if (value !== undefined && !isIsoDay(value)) {
      throw invalidValue(`Invalid ${field}: ${value}. Use the format YYYY-MM-DD.`);
    }
  }
  const start = input.periodStart ?? monthOf(today).start;
  const end = input.periodEnd ?? monthOf(start).end;
  checkPeriod(start, end);
  return { start, end };
}

export function checkPeriod(start: string, end: string): void {
  if (end < start) {
    throw invalidValue(`period_end (${end}) cannot be before period_start (${start}).`);
  }
}

/** Trims the title and checks its length (3-120). */
export function validateObjectiveTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed.length < OBJECTIVE_TITLE_MIN || trimmed.length > OBJECTIVE_TITLE_MAX) {
    throw invalidValue(
      `The objective title must be ${OBJECTIVE_TITLE_MIN} to ${OBJECTIVE_TITLE_MAX} characters long (it has ${trimmed.length}).`,
    );
  }
  return trimmed;
}

/** Trims a required text field; empty is `invalid_value`. */
export function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed === "") throw invalidValue(`${field} cannot be empty.`);
  return trimmed;
}

/** An active objective closes from its last day on (check_in `objectives_closing`). */
export function isClosing(o: { status: ObjectiveStatus; periodEnd: string }, today: string): boolean {
  return o.status === "active" && o.periodEnd <= today;
}

/**
 * Days since the last movement: the latest event on a linked card, or the objective's creation day
 * when no linked card has an event yet.
 */
export function daysSince(day: string, today: string): number {
  return calendarDaysBetween(day, today);
}

/** Active and without movement for `OBJECTIVE_STALLED_DAYS` days or more. */
export function isStalled(status: ObjectiveStatus, idleDays: number): boolean {
  return status === "active" && idleDays >= OBJECTIVE_STALLED_DAYS;
}
