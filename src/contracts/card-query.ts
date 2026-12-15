/**
 * Cards query screen (`/cards`, docs/ui/ds/app-v3.html "Cards"): text search plus status, project,
 * workstream (with a project), owner, requester, due window, attention and sort, one page at a time. The whole query lives in
 * the URL; the agent answers the same question with `search_cards`.
 */
import { z } from "zod";
import { STATUSES } from "@/domain/status";
import {
  DaySchema,
  HandleSchema,
  PersonSchema,
  ProjectRefSchema,
  ProjectSlugSchema,
  RefSchema,
  StatusSchema,
  TimestampSchema,
  WorkstreamRefSchema,
} from "./common";

export const CARD_QUERY_PAGE_SIZE = 25;

/** `open` (inbox, todo, doing, waiting) is the default; `all` drops the status filter. */
export const CARD_QUERY_STATUSES = ["open", "all", ...STATUSES] as const;
export type CardQueryStatus = (typeof CARD_QUERY_STATUSES)[number];

/** Due windows relative to today (organization timezone). */
export const CARD_QUERY_DUE = ["overdue", "next7", "next30", "set", "none"] as const;
export type CardQueryDue = (typeof CARD_QUERY_DUE)[number];

/** `recent`: last event first (the default); `due`: earliest due first; `created`: newest first. */
export const CARD_QUERY_SORTS = ["recent", "due", "created"] as const;
export type CardQuerySort = (typeof CARD_QUERY_SORTS)[number];

export const CardQueryInput = z.object({
  q: z.string().max(200).optional().describe("Text in the title or definition, or a card ref."),
  status: z.enum(CARD_QUERY_STATUSES).optional().describe("open by default."),
  project: ProjectSlugSchema.optional(),
  workstream: z.string().min(1).max(64).optional().describe("Workstream slug; needs project."),
  owner: HandleSchema.optional(),
  requester: HandleSchema.optional(),
  due: z.enum(CARD_QUERY_DUE).optional(),
  attention: z.boolean().optional().describe("Only stale doing cards and overdue waits."),
  sort: z.enum(CARD_QUERY_SORTS).optional().describe("recent by default."),
  page: z.number().int().min(1).optional().describe("1-based page; clamped to the last page."),
});
export type CardQueryInput = z.infer<typeof CardQueryInput>;

export const CardQueryRowSchema = z.object({
  ref: RefSchema,
  title: z.string(),
  project: ProjectRefSchema,
  workstream: WorkstreamRefSchema.nullable(),
  owner: PersonSchema.nullable(),
  status: StatusSchema,
  last_event_at: TimestampSchema.describe("Latest event of the card (its update time without events)."),
  due_on: DaySchema.nullable(),
  stale_days: z
    .number()
    .int()
    .nullable()
    .describe("Business days without an event, set only for a stale doing card."),
  overdue_days: z
    .number()
    .int()
    .nullable()
    .describe("Days past recheck_on, set only for a waiting card due today or earlier (0 = today)."),
});
export type CardQueryRow = z.infer<typeof CardQueryRowSchema>;

export const CardQueryResponse = z.object({
  as_of: TimestampSchema.describe("Server clock of the read (for relative times)."),
  today: DaySchema,
  timezone: z.string(),
  viewer: PersonSchema,
  total: z.number().int().min(0).describe("Cards matching every filter."),
  scope_total: z.number().int().min(0).describe("Cards matching the status filter alone."),
  page: z.number().int().min(1),
  pages: z.number().int().min(1),
  page_size: z.number().int().min(1),
  cards: z.array(CardQueryRowSchema),
  filters: z.object({
    projects: z.array(ProjectRefSchema).describe("Projects the viewer reads, by name (archived left out, except the one filtered by)."),
    people: z.array(PersonSchema).describe("Organization members, by name."),
    workstreams: z
      .array(WorkstreamRefSchema)
      .describe("With a project filter: its active workstreams plus the one filtered by; empty otherwise."),
  }),
});
export type CardQueryResponse = z.infer<typeof CardQueryResponse>;
