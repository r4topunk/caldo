/**
 * `GET /api/v1/feed/projects`: for a period, the cards that had events, grouped by project
 * (docs/ui/ds/feed-v2.html). Days are local days in `timezone`.
 */
import { z } from "zod";
import { LINK_KINDS } from "@/domain/link";
import {
  DaySchema,
  HandleSchema,
  PersonSchema,
  ProjectRefSchema,
  ProjectSlugSchema,
  RefSchema,
  SizeSchema,
  StatusSchema,
  TimestampSchema,
} from "./common";
import { CARD_EVENT_TYPES } from "./event-types";

export const FEED_PERIODS = ["day", "week"] as const;
export type FeedPeriod = (typeof FEED_PERIODS)[number];

/** A card's outcome: its status, except `request` for an open card someone asked of its owner. */
export const OUTCOMES = ["waiting", "request", "doing", "todo", "done", "discarded", "inbox"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const ProjectFeedQuery = z.object({
  period: z
    .enum(FEED_PERIODS)
    .optional()
    .describe("day (the local date, the default) or week (Monday through the local date)."),
  date: DaySchema.optional().describe("Local date the period ends on; today by default."),
  projects: z.array(ProjectSlugSchema).optional().describe("Only these projects (slugs)."),
  people: z
    .array(HandleSchema)
    .optional()
    .describe("Only cards where any of these people wrote an event in the period (handles)."),
  timezone: z
    .string()
    .min(1)
    .optional()
    .describe("IANA timezone for days; the organization timezone (America/Sao_Paulo) by default."),
});
export type ProjectFeedQuery = z.infer<typeof ProjectFeedQuery>;

export const LinkChipSchema = z
  .object({
    url: z.string(),
    kind: z.enum(LINK_KINDS),
    label: z.string(),
    sub: z.string().optional().describe("Quiet second part (run id, sha, file name, host)."),
    evidence: z.boolean().describe("True when the link was given as done evidence."),
  })
  .describe("A link chip derived from the URL alone (describeLink).");
export type LinkChip = z.infer<typeof LinkChipSchema>;

export const FeedFactSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("waiting"), waiting_for: z.string(), recheck_on: DaySchema }),
    z.object({ kind: z.literal("done_when"), text: z.string() }),
    z.object({ kind: z.literal("discarded"), reason: z.string() }),
    z.object({ kind: z.literal("evidence"), text: z.string() }),
    z.object({ kind: z.literal("update"), text: z.string() }),
  ])
  .describe("The one fact the row shows under the title.");
export type FeedFact = z.infer<typeof FeedFactSchema>;

const FieldValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const EventBase = z.object({
  id: z.uuid(),
  at: TimestampSchema.describe("When it was recorded in Caldo."),
  on: DaySchema.describe("Day the work happened; earlier than the day of at when told late."),
  actor: PersonSchema,
  client: z.string(),
});

export const FeedCardEventSchema = z
  .discriminatedUnion("kind", [
    EventBase.extend({ kind: z.literal("requested"), to: PersonSchema, status: StatusSchema }),
    EventBase.extend({ kind: z.literal("created"), status: StatusSchema }),
    EventBase.extend({
      kind: z.literal("recorded_done"),
      evidence: z.string().nullable(),
      size: SizeSchema.nullable(),
    }),
    EventBase.extend({
      kind: z.literal("started"),
      from: StatusSchema.nullable(),
      done_when: z.string().nullable(),
    }),
    EventBase.extend({
      kind: z.literal("waiting"),
      waiting_for: z.string().nullable(),
      recheck_on: DaySchema.nullable(),
    }),
    EventBase.extend({
      kind: z.literal("waiting_closed"),
      to: StatusSchema.nullable(),
      waiting_for: z.string().nullable(),
    }),
    EventBase.extend({
      kind: z.literal("moved"),
      from: StatusSchema.nullable(),
      to: StatusSchema.nullable(),
    }),
    EventBase.extend({
      kind: z.literal("reopened"),
      from: StatusSchema.nullable(),
      to: StatusSchema.nullable(),
    }),
    EventBase.extend({
      kind: z.literal("done"),
      evidence: z.string().nullable(),
      size: SizeSchema.nullable(),
    }),
    EventBase.extend({ kind: z.literal("discarded"), reason: z.string().nullable() }),
    EventBase.extend({
      kind: z.literal("update"),
      text: z.string().nullable(),
      link: z.string().nullable(),
    }),
    EventBase.extend({
      kind: z.literal("field_changed"),
      field: z.string(),
      before: FieldValue,
      after: FieldValue,
    }),
    EventBase.extend({
      kind: z.literal("other"),
      type: z.enum(CARD_EVENT_TYPES),
      text: z.string().nullable(),
    }),
  ])
  .describe(
    "One event of the period. requested: created for someone else; recorded_done: created directly in done (the quick record, one entry); started: moved to doing.",
  );
export type FeedCardEvent = z.infer<typeof FeedCardEventSchema>;

export const FeedCardSchema = z.object({
  ref: RefSchema,
  title: z.string(),
  status: StatusSchema.describe("Current status."),
  outcome: z.enum(OUTCOMES),
  request: z
    .object({ from: PersonSchema, to: PersonSchema })
    .nullable()
    .describe("Set when outcome is request: requester and owner."),
  latest_at: TimestampSchema,
  latest_by: PersonSchema,
  latest_client: z.string(),
  fact: FeedFactSchema.nullable().describe("Null for a bare done (or nothing to say)."),
  links: z.array(LinkChipSchema).describe("Links of the period's events, deduplicated, newest first."),
  people: z.array(PersonSchema).describe("Distinct authors of the period's events, newest first."),
  events: z.array(FeedCardEventSchema).describe("The period's events, newest first."),
});
export type FeedCard = z.infer<typeof FeedCardSchema>;

export const FeedProjectSchema = ProjectRefSchema.extend({
  latest_at: TimestampSchema,
  summary: z
    .object(Object.fromEntries(OUTCOMES.map((o) => [o, z.number().int().min(0)])) as Record<
      Outcome,
      z.ZodNumber
    >)
    .describe("Cards in this list by current outcome (zeros included)."),
  people: z.array(PersonSchema).describe("Distinct authors of the period's events in this project."),
  cards: z.array(FeedCardSchema).describe("Latest event first."),
});
export type FeedProject = z.infer<typeof FeedProjectSchema>;

export const ProjectFeedResponse = z.object({
  period: z.enum(FEED_PERIODS),
  from: DaySchema.describe("First local day of the period."),
  to: DaySchema.describe("Last local day of the period (inclusive)."),
  timezone: z.string(),
  viewer: PersonSchema,
  projects: z.array(FeedProjectSchema).describe("Latest event first."),
  filters: z
    .object({
      projects: z.array(ProjectRefSchema).describe("Projects the viewer can filter by, by name."),
      people: z.array(PersonSchema).describe("Organization members, by name."),
    })
    .describe("Options for the filter bar."),
});
export type ProjectFeedResponse = z.infer<typeof ProjectFeedResponse>;
