/**
 * The timeline's state lives in the URL, so /feed is server-rendered and linkable:
 * `/feed?period=30d&q=landing&project=birch&ws=birch.site&person=skyler&type=update&status=doing`.
 *
 * - `period`: today | 7d (default, left out) | 30d. The by-card view's `day` and `week` map to
 *   today and 7d, so its old links still land somewhere sensible.
 * - `tab` (the removed ready-made views) is ignored: old `tab=` links land on everything.
 * - `project`, `ws`, `person`, `type`, `status` repeat. The bar has no Tipo or Status menu any more,
 *   but `type` and `status` still filter, so old links keep working (shown in the active line). `ws` is `<project>.<workstream>` (the
 *   workstream slug never has a dot), `<project>._` for cards without one.
 *
 * Unreadable values are dropped; slugs and handles are lower case.
 */
import { ACTIVITY_PERIODS, ACTIVITY_TYPES, type ActivityPeriod, type ActivityType } from "@/contracts";
import { STATUSES, type Status } from "@/domain/status";

export type ActivityState = {
  period: ActivityPeriod;
  q: string;
  projects: string[];
  ws: string[];
  people: string[];
  types: ActivityType[];
  statuses: Status[];
};

type Params = Record<string, string | string[] | undefined>;

const SLUG = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const WS = /^[a-z0-9][a-z0-9_.-]{0,63}\.(?:[a-z0-9][a-z0-9-]{0,39}|_)$/;
export const Q_MAX = 200;

function list(value: string | string[] | undefined): string[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function many(value: string | string[] | undefined, valid: (v: string) => boolean): string[] {
  const out: string[] = [];
  for (const raw of list(value)) {
    const v = raw.trim().replace(/^@/, "").toLowerCase();
    if (valid(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

function oneOf<T extends string>(values: readonly T[], value: string | string[] | undefined): T[] {
  return many(value, (v) => (values as readonly string[]).includes(v)) as T[];
}

export function parseActivityParams(params: Params): ActivityState {
  const rawPeriod = first(params.period);
  const period: ActivityPeriod =
    rawPeriod === "day"
      ? "today"
      : (ACTIVITY_PERIODS as readonly string[]).includes(rawPeriod ?? "")
        ? (rawPeriod as ActivityPeriod)
        : "7d";
  const projects = many(params.project, (v) => SLUG.test(v));
  return {
    period,
    q: (first(params.q) ?? "").trim().slice(0, Q_MAX),
    projects,
    // A workstream only means something inside a selected project.
    ws: many(params.ws, (v) => WS.test(v) && projects.includes(v.slice(0, v.lastIndexOf(".")))),
    people: many(params.person, (v) => SLUG.test(v)),
    types: oneOf(ACTIVITY_TYPES, params.type),
    statuses: oneOf(STATUSES, params.status),
  };
}

/** Repeated params in a stable order; defaults left out. */
function params(s: ActivityState, api: boolean): URLSearchParams {
  const q = new URLSearchParams();
  if (api || s.period !== "7d") q.set("period", s.period);
  if (s.q) q.set("q", s.q);
  for (const v of s.projects) q.append("project", v);
  for (const v of s.ws) q.append("ws", v);
  for (const v of s.people) q.append("person", v);
  for (const v of s.types) q.append("type", v);
  for (const v of s.statuses) q.append("status", v);
  return q;
}

export function activityUrl(s: ActivityState): string {
  const qs = params(s, false).toString();
  return qs ? `/feed?${qs}` : "/feed";
}

/** The same state as a `GET /api/v1/feed/activity` URL (the "Carregar mais" fetch). */
export function activityApiUrl(s: ActivityState, cursor?: string): string {
  const q = params(s, true);
  if (cursor) q.set("cursor", cursor);
  return `/api/v1/feed/activity?${q.toString()}`;
}

/** True when a search or a facet is on (the period is not a filter). */
export function isFiltered(s: ActivityState): boolean {
  return !!s.q || [s.projects, s.ws, s.people, s.types, s.statuses].some((l) => l.length > 0);
}

/** The state without search and facets. */
export function cleared(s: ActivityState): ActivityState {
  return { ...s, q: "", projects: [], ws: [], people: [], types: [], statuses: [] };
}

/** The list with `value` added, or removed when it is there. */
export function toggle<T extends string>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

/** New project selection; workstreams of projects no longer selected go with them. */
export function withProjects(s: ActivityState, projects: string[]): ActivityState {
  return { ...s, projects, ws: s.ws.filter((w) => projects.includes(w.slice(0, w.lastIndexOf(".")))) };
}
