/**
 * The by-card feed's state lives in the URL
 * (`/feed?view=cards&period=week&date=2026-11-06&project=birch&project=solar&person=skyler`), so the page is
 * server-rendered, linkable and works without JS. Slugs and handles are compared
 * case-insensitively and written in lower case. `date` is the local day the period ends on; absent
 * means today.
 */
import { addDays, isIsoDay } from "@/domain/size";

export type FeedPeriod = "day" | "week";
export type FeedState = { period: FeedPeriod; projects: string[]; people: string[]; date?: string };

type Params = Record<string, string | string[] | undefined>;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

function many(value: string | string[] | undefined): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const out: string[] = [];
  for (const raw of list) {
    const v = raw.trim().replace(/^@/, "").toLowerCase();
    if (SLUG.test(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

export function parseFeedParams(params: Params): FeedState {
  const period = Array.isArray(params.period) ? params.period[0] : params.period;
  const date = (Array.isArray(params.date) ? params.date[0] : params.date)?.trim();
  return {
    period: period === "week" ? "week" : "day",
    projects: many(params.project),
    people: many(params.person),
    ...(date && isIsoDay(date) ? { date } : {}),
  };
}

export function feedUrl(s: FeedState): string {
  const q = new URLSearchParams();
  // "Por card": without it /feed renders the timeline (activity-url.ts).
  q.set("view", "cards");
  if (s.period === "week") q.set("period", "week");
  if (s.date) q.set("date", s.date);
  for (const p of s.projects) q.append("project", p.toLowerCase());
  for (const p of s.people) q.append("person", p.toLowerCase());
  return `/feed?${q.toString()}`;
}

/** The list with `value` added, or removed when it is there. */
export function toggled(list: string[], value: string): string[] {
  const v = value.toLowerCase();
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** Monday of the ISO week of a `YYYY-MM-DD` day. */
function mondayOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/**
 * Previous and next periods of the one ending on `to` (a day, or the week Monday..`to`). The
 * previous week is a whole week (it ends on Sunday); the next one ends on its Sunday or today,
 * whichever comes first. `next` is null when it would start after today: never step into the
 * future. A period ending today drops `date` from the URL.
 */
export function stepDates(
  period: FeedPeriod,
  to: string,
  today: string,
): { prev: string | undefined; next: string | undefined | null } {
  const canonical = (day: string) => (day >= today ? undefined : day);
  if (period === "day") {
    const next = addDays(to, 1);
    return { prev: canonical(addDays(to, -1)), next: next > today ? null : canonical(next) };
  }
  const monday = mondayOf(to);
  const nextMonday = addDays(monday, 7);
  const nextSunday = addDays(monday, 13);
  return {
    prev: canonical(addDays(monday, -1)),
    next: nextMonday > today ? null : canonical(nextSunday < today ? nextSunday : today),
  };
}

/**
 * The state after the Dia/Semana toggle. A past date is normalised so the new period is whole: a
 * week ends on its Sunday (or today), a day taken from a week is that week's Friday (or today).
 * A result of today or later drops `date`.
 */
export function withPeriod(s: FeedState, period: FeedPeriod, today: string): FeedState {
  if (period === s.period || !s.date) return { ...s, period };
  const monday = mondayOf(s.date);
  const end = addDays(monday, period === "week" ? 6 : 4);
  const next: FeedState = { ...s, period, date: end };
  if (end >= today) delete next.date;
  return next;
}
