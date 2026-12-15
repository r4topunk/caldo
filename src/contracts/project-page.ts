/**
 * `GET /api/v1/projects/:slug`: the Projeto screen (docs/ui/ds/app-v3.html, decision A3). The
 * head and tab counts on every tab, then the body of the requested tab: open cards grouped by
 * status, done cards grouped by week, the project's activity, or its people.
 */
import { z } from "zod";
import {
  DaySchema,
  PersonSchema,
  ProjectRefSchema,
  ProjectSlugSchema,
  RefSchema,
  SizeSchema,
  TimestampSchema,
  WorkstreamRefSchema,
} from "./common";
import { ObjectiveRefSchema, ProjectObjectivesBlockSchema, ProjectObjectivesResponse } from "./objectives";
import { FEED_PERIODS, FeedProjectSchema, LinkChipSchema } from "./project-feed";

export const PROJECT_TABS = ["open", "done", "activity", "people", "objectives"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

/** Open statuses in the order the page groups them. */
export const PROJECT_OPEN_GROUPS = ["doing", "waiting", "todo", "inbox"] as const;
export type ProjectOpenGroup = (typeof PROJECT_OPEN_GROUPS)[number];

export const PROJECT_DONE_WEEKS_DEFAULT = 4;
export const PROJECT_DONE_WEEKS_MAX = 104;

export const ProjectPageQuery = z.object({
  slug: ProjectSlugSchema.describe("Project slug, case-insensitive."),
  tab: z.enum(PROJECT_TABS).optional().describe("open (the default), done, activity or people."),
  weeks: z
    .number()
    .int()
    .min(1)
    .max(PROJECT_DONE_WEEKS_MAX)
    .optional()
    .describe("done tab: how many weeks back, the current one included (4 by default)."),
  period: z
    .enum(FEED_PERIODS)
    .optional()
    .describe("activity tab: day (today) or week (Monday through today, the default)."),
  workstream: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe("open and done tabs: only cards of this workstream (slug). Unknown is not_found."),
  objective: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe('open and done tabs: only cards of this objective (ref like SOLAR-O1, or O1), or "none" for cards without one. Unknown is not_found.'),
});
export type ProjectPageQuery = z.infer<typeof ProjectPageQuery>;

export const ProjectPageMemberSchema = z.object({
  person: PersonSchema,
  role: z.enum(["lead", "member", "viewer"]).describe("lider, membro or leitor in the UI."),
  open_count: z.number().int().min(0).describe("Open cards in this project the person owns or co-owns."),
});
export type ProjectPageMember = z.infer<typeof ProjectPageMemberSchema>;

/** The most useful fact of an open row, by priority: alert, recheck, due date, request, age. */
export const OpenSignalSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("overdue"), recheck_on: DaySchema, days: z.number().int().min(0) }),
  z.object({ kind: z.literal("stale"), idle_business_days: z.number().int().min(0) }),
  z.object({ kind: z.literal("recheck"), recheck_on: DaySchema }),
  z.object({ kind: z.literal("due"), due_on: DaySchema }),
  z.object({ kind: z.literal("asked"), by: PersonSchema, at: TimestampSchema }),
  z.object({ kind: z.literal("age"), at: TimestampSchema }),
]);
export type OpenSignal = z.infer<typeof OpenSignalSchema>;

export const ProjectOpenCardSchema = z.object({
  ref: RefSchema,
  title: z.string(),
  status: z.enum(PROJECT_OPEN_GROUPS),
  owner: PersonSchema.nullable(),
  workstream: WorkstreamRefSchema.nullable(),
  objective: ObjectiveRefSchema.nullable().describe("Objective the card advances, if any."),
  done_when: z.string().nullable(),
  waiting_for: z.string().nullable(),
  last_event_at: TimestampSchema.describe("Latest event (updated_at when the card has none)."),
  signal: OpenSignalSchema,
});
export type ProjectOpenCard = z.infer<typeof ProjectOpenCardSchema>;

export const ProjectDoneCardSchema = z.object({
  ref: RefSchema,
  title: z.string(),
  owner: PersonSchema.nullable(),
  workstream: WorkstreamRefSchema.nullable(),
  objective: ObjectiveRefSchema.nullable(),
  done_at: TimestampSchema,
  size: SizeSchema.nullable(),
  evidence: z.string().nullable().describe("Evidence sentence; null when the evidence is a link."),
  link: LinkChipSchema.nullable().describe("Evidence link as a chip; null when it is a sentence."),
});
export type ProjectDoneCard = z.infer<typeof ProjectDoneCardSchema>;

const Head = z.object({
  project: ProjectRefSchema.extend({ archived: z.boolean() }),
  viewer: PersonSchema,
  timezone: z.string(),
  today: DaySchema,
  open_count: z.number().int().min(0),
  done_this_week: z.number().int().min(0).describe("Done since Monday of this week (local)."),
  done_count: z.number().int().min(0).describe("Every done card of the project."),
  members: z.array(ProjectPageMemberSchema).describe("Leads first, then members, then viewers; by name."),
  workstreams: z
    .array(WorkstreamRefSchema.extend({ open_count: z.number().int().min(0) }))
    .describe("Active workstreams, plus archived ones that still have open cards; by name."),
  workstream: WorkstreamRefSchema.nullable().describe("The workstream filter applied, if any."),
  objectives: ProjectObjectivesBlockSchema.describe("Active objectives with reference counts, and the \"Without objective\" counts."),
  objective_filter: z
    .union([ObjectiveRefSchema, z.literal("none")])
    .nullable()
    .describe('The objective filter applied: a ref, "none" (cards without one), or null.'),
});

export const ProjectPageResponse = z.discriminatedUnion("tab", [
  Head.extend({
    tab: z.literal("open"),
    counts: z.object(
      Object.fromEntries(PROJECT_OPEN_GROUPS.map((s) => [s, z.number().int().min(0)])) as Record<
        ProjectOpenGroup,
        z.ZodNumber
      >,
    ),
    overdue_count: z.number().int().min(0).describe("Waiting cards whose recheck day has come."),
    stale_count: z.number().int().min(0).describe("Doing cards idle for the org's stale days."),
    groups: z
      .array(z.object({ status: z.enum(PROJECT_OPEN_GROUPS), cards: z.array(ProjectOpenCardSchema) }))
      .describe("Doing, waiting, todo, inbox; empty groups left out."),
  }),
  Head.extend({
    tab: z.literal("done"),
    weeks: z.number().int().min(1).describe("Weeks covered, the current one included."),
    more: z.boolean().describe("True when older done cards exist and the window is below the maximum."),
    groups: z
      .array(z.object({ from: DaySchema, to: DaySchema, cards: z.array(ProjectDoneCardSchema) }))
      .describe("Weeks (Monday to Sunday) with done cards, newest first; cards newest first."),
  }),
  Head.extend({
    tab: z.literal("activity"),
    period: z.enum(FEED_PERIODS),
    from: DaySchema,
    to: DaySchema,
    feed: FeedProjectSchema.nullable().describe("Null when no card of the project moved."),
  }),
  Head.extend({ tab: z.literal("people") }),
  Head.extend({
    tab: z.literal("objectives"),
    closed: ProjectObjectivesResponse.shape.objectives.describe(
      "Closed objectives, latest closed first, each with its verdict, note and linked cards.",
    ),
  }),
]);
export type ProjectPageResponse = z.infer<typeof ProjectPageResponse>;
