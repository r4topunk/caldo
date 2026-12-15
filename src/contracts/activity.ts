/**
 * `/feed` (Linha do tempo) and `GET /api/v1/feed/activity`: the period's events newest first, with
 * a search, facets (project, workstream, person, type, current card status) and ready-made views,
 * each facet option counted with every other active filter applied (standard faceting).
 */
import { z } from "zod";
import { CARD_EVENT_TYPES } from "./event-types";
import {
  DaySchema,
  PersonSchema,
  ProjectRefSchema,
  RefSchema,
  StatusSchema,
  TimestampSchema,
  WorkstreamRefSchema,
} from "./common";
import { FeedCardEventSchema, LinkChipSchema } from "./project-feed";

export const ACTIVITY_LIMIT_DEFAULT = 50;
export const ACTIVITY_LIMIT_MAX = 100;

/** Rolling periods ending today in the organization timezone. */
export const ACTIVITY_PERIODS = ["today", "7d", "30d"] as const;
export type ActivityPeriod = (typeof ACTIVITY_PERIODS)[number];

/** Ready-made views ("visões prontas"). */
export const ACTIVITY_VIEWS = ["all", "mine", "following", "requests", "links"] as const;
export type ActivityView = (typeof ACTIVITY_VIEWS)[number];

/** Event type groups of the Tipo facet. */
export const ACTIVITY_TYPES = ["update", "status", "done", "created", "discarded", "other"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** Workstream filter value for the cards of a project without one: `<project>._`. */
export const NO_WORKSTREAM = "_";

export const ActivityQuery = z.object({
  period: z.enum(ACTIVITY_PERIODS).optional().describe("today, 7d (the default) or 30d, ending today."),
  view: z
    .enum(ACTIVITY_VIEWS)
    .optional()
    .describe(
      "all (default); mine: cards the person owns; following: cards the person follows; requests: open cards the person owns that someone else asked for; links: events with a link or a URL in the text.",
    ),
  q: z
    .string()
    .max(200)
    .optional()
    .describe(
      "Search, case-insensitive; every word must match the card title, the ref (SOLAR-42), the event text, link or evidence. #258 also matches a pull request or issue number in a link.",
    ),
  projects: z.array(z.string().min(1).max(64)).optional().describe("Project slugs."),
  workstreams: z
    .array(z.string().min(1).max(130))
    .optional()
    .describe(
      "Workstreams as <project>.<workstream> (e.g. birch.site); <project>._ is the project's cards without one. Only applied to selected projects.",
    ),
  people: z.array(z.string().min(1).max(64)).optional().describe("Handles of who wrote the event or is mentioned in it."),
  types: z.array(z.enum(ACTIVITY_TYPES)).optional().describe("Event type groups."),
  statuses: z.array(StatusSchema).optional().describe("Current status of the card."),
  cursor: z.string().min(1).optional().describe("Opaque cursor from next_cursor of the previous page."),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ACTIVITY_LIMIT_MAX)
    .optional()
    .describe(`Page size, ${ACTIVITY_LIMIT_DEFAULT} by default.`),
});
export type ActivityQuery = z.infer<typeof ActivityQuery>;

export const ActivityEventSchema = z.object({
  id: z.uuid(),
  type: z.enum(CARD_EVENT_TYPES),
  group: z.enum(ACTIVITY_TYPES),
  ref: RefSchema,
  card_title: z.string(),
  card_status: StatusSchema.describe("Current status of the card."),
  card_owner: PersonSchema.nullable().describe("Current owner of the card; null when it has none (inbox)."),
  project: ProjectRefSchema,
  workstream: WorkstreamRefSchema.nullable(),
  entry: FeedCardEventSchema.describe("The event as the feed phrases it (actor, kind, details)."),
  links: z.array(LinkChipSchema).describe("Event link, URL evidence and URLs in the text, deduplicated."),
});
export type ActivityEvent = z.infer<typeof ActivityEventSchema>;

const Count = z.number().int().min(0);

export const ActivityFacetsSchema = z
  .object({
    projects: z.array(ProjectRefSchema.extend({ count: Count, selected: z.boolean() })),
    workstreams: z
      .array(
        z.object({
          project: z.string().describe("Project slug."),
          slug: z.string().describe(`Workstream slug; "${NO_WORKSTREAM}" for cards without one.`),
          name: z.string().nullable().describe("Null for cards without a workstream."),
          value: z.string().describe("Filter value, <project>.<slug>."),
          count: Count,
          selected: z.boolean(),
        }),
      )
      .describe("Workstreams of the selected projects only; empty without a project filter."),
    people: z.array(PersonSchema.extend({ count: Count, selected: z.boolean() })),
    types: z.array(z.object({ value: z.enum(ACTIVITY_TYPES), count: Count, selected: z.boolean() })),
    statuses: z.array(z.object({ value: StatusSchema, count: Count, selected: z.boolean() })),
    views: z.array(z.object({ value: z.enum(ACTIVITY_VIEWS), count: Count })),
  })
  .describe(
    "Options with the number of events in the period, counted with every other active filter but not the facet's own; sorted by count, then name.",
  );
export type ActivityFacets = z.infer<typeof ActivityFacetsSchema>;

export const ActivityFiltersSchema = z
  .object({
    view: z.enum(ACTIVITY_VIEWS),
    q: z.string(),
    projects: z.array(z.string()),
    workstreams: z.array(z.string()),
    people: z.array(z.string()),
    types: z.array(z.enum(ACTIVITY_TYPES)),
    statuses: z.array(StatusSchema),
  })
  .describe("The filters applied: unknown or unreadable projects, workstreams and people are dropped.");
export type ActivityFilters = z.infer<typeof ActivityFiltersSchema>;

export const ActivityResponse = z.object({
  period: z.enum(ACTIVITY_PERIODS),
  from: DaySchema.describe("First local day of the period."),
  to: DaySchema.describe("Last local day of the period (today)."),
  timezone: z.string(),
  viewer: PersonSchema,
  filters: ActivityFiltersSchema,
  events: z.array(ActivityEventSchema).describe("Newest first (by the day the work happened)."),
  next_cursor: z.string().nullable().describe("Pass as cursor for the next page; null at the end."),
  facets: ActivityFacetsSchema,
  totals: z.object({
    period: Count.describe("Every readable event in the period, no filter."),
    matching: Count.describe("Events matching every filter."),
  }),
  seen_at: TimestampSchema.nullable().describe(
    "Recorded time of the newest event the viewer saw in Atividade; events recorded after it are new. Null before the first visit.",
  ),
});
export type ActivityResponse = z.infer<typeof ActivityResponse>;

/** Moves the viewer's "visto até aqui" line forward (never back). */
export const MarkActivitySeenInput = z.object({
  at: TimestampSchema.describe("Recorded time of the newest event shown."),
});
export type MarkActivitySeenInput = z.infer<typeof MarkActivitySeenInput>;
