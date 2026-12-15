/**
 * Objectives (spec "Objectives"): a measurable result of a project for a period, with an owner who
 * gives the verdict on close. MCP inputs and outputs (people as handles) and the read models of
 * the web pages (people as `Person`).
 */
import { z } from "zod";
import { OBJECTIVE_OUTCOMES, OBJECTIVE_STATUSES } from "@/domain/objective";
import {
  DaySchema,
  HandleSchema,
  PersonInputSchema,
  PersonSchema,
  ProjectRefSchema,
  ProjectSlugSchema,
  RefSchema,
  SizeSchema,
  StatusSchema,
  TimestampSchema,
  UrlSchema,
} from "./common";

export const ObjectiveRefSchema = z
  .string()
  .regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-[Oo]\d+$/, "Expected an objective ref like SOLAR-O1")
  .describe("Objective reference: project slug in upper case, -O and the number (e.g. SOLAR-O1).");

/**
 * An objective as a card write names it: free text, resolved by the service (full ref, short ref
 * within the card's project, or the title of an active objective), so an unknown value gets an
 * `invalid_value` listing the active objectives instead of a format error.
 */
export const ObjectiveInputSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe(
    "Active objective of the card's project: its ref (SOLAR-O1), short ref (O1) or exact title (case and accents ignored).",
  );

export const ObjectiveStatusSchema = z
  .enum(OBJECTIVE_STATUSES)
  .describe("active until closed; a closed objective is final (never reopened or edited).");

export const ObjectiveOutcomeSchema = z
  .enum(OBJECTIVE_OUTCOMES)
  .describe("Verdict on close, given by the owner: met, partial, missed or dropped.");

const ObjectiveTitle = z
  .string()
  .describe('The result, not the activity (e.g. "Infra off Lia\'s personal card"); 3-120 characters.');
const Measure = z
  .string()
  .min(1)
  .describe('How we know it was reached, verifiable (e.g. "No SOLAR charges on Lia\'s personal card").');

// ---------------------------------------------------------------- MCP shapes

export const ObjectiveSchema = z
  .object({
    ref: ObjectiveRefSchema,
    project: ProjectSlugSchema,
    title: z.string(),
    measure: z.string(),
    owner: HandleSchema.describe("Who gives the verdict on close."),
    period_start: DaySchema,
    period_end: DaySchema,
    status: ObjectiveStatusSchema,
    outcome: ObjectiveOutcomeSchema.nullable().describe("Set on close."),
    close_note: z.string().nullable().describe("One sentence given on close."),
    close_link: z.string().nullable(),
    closed_at: TimestampSchema.nullable(),
    closed_by: HandleSchema.nullable(),
    created_by: HandleSchema,
    created_via: z.string(),
    created_at: TimestampSchema,
    updated_at: TimestampSchema,
  })
  .describe("An objective of a project.");
export type ObjectiveOutput = z.infer<typeof ObjectiveSchema>;

/** An active objective as search_cards lists it next to the workstreams. */
export const ObjectiveChoiceSchema = z
  .object({
    ref: ObjectiveRefSchema,
    title: z.string(),
    owner: HandleSchema,
    period_end: DaySchema,
  })
  .describe("An active objective: a value create_card and update_card accept as objective.");
export type ObjectiveChoice = z.infer<typeof ObjectiveChoiceSchema>;

/** The objective a card points to, as get_card shows it. */
export const CardObjectiveSchema = z
  .object({
    ref: ObjectiveRefSchema,
    title: z.string(),
    measure: z.string(),
    owner: HandleSchema,
    period_end: DaySchema,
    status: ObjectiveStatusSchema,
    outcome: ObjectiveOutcomeSchema.nullable(),
  })
  .describe("The objective the card advances.");

export const CreateObjectiveInput = z.object({
  project: ProjectSlugSchema,
  title: ObjectiveTitle,
  measure: Measure,
  owner: PersonInputSchema.describe(
    "Who gives the verdict (handle, or a unique display name); must be able to manage the project's objectives (member, lead or org admin; not a viewer).",
  ),
  period_start: DaySchema.optional().describe("First day; the 1st of the current month by default."),
  period_end: DaySchema.optional().describe(
    "Last day; the last day of period_start's month by default. A 2 to 4 week period is fine.",
  ),
});
export type CreateObjectiveInput = z.infer<typeof CreateObjectiveInput>;
export const CreateObjectiveOutput = ObjectiveSchema;

export const CloseObjectiveSchema = z
  .object({
    outcome: ObjectiveOutcomeSchema,
    note: z.string().min(1).describe("One sentence: why this verdict, citing card refs."),
    link: UrlSchema.optional(),
  })
  .describe("Closes the objective with the owner's verdict. Final: it cannot be reopened.");

export const UpdateObjectiveInput = z.object({
  ref: ObjectiveRefSchema,
  title: ObjectiveTitle.optional(),
  measure: Measure.optional(),
  owner: PersonInputSchema.optional().describe("New owner; same rule as on create (member, lead or org admin; not a viewer)."),
  period_end: DaySchema.optional().describe("New last day; not before period_start."),
  close: CloseObjectiveSchema.optional().describe("Close instead of editing; not together with edits."),
});
export type UpdateObjectiveInput = z.infer<typeof UpdateObjectiveInput>;
export const UpdateObjectiveOutput = ObjectiveSchema;

export const ReviewObjectivesInput = z.object({
  project: ProjectSlugSchema,
  from: DaySchema.optional().describe("First day of the window; 13 days before to by default (14 days)."),
  to: DaySchema.optional().describe("Last day of the window; today by default."),
});
export type ReviewObjectivesInput = z.infer<typeof ReviewObjectivesInput>;

const ReviewDoneCard = z.object({
  ref: RefSchema,
  title: z.string(),
  owner: HandleSchema.nullable(),
  size: SizeSchema.nullable(),
  evidence: z.string().nullable(),
  done_at: TimestampSchema,
});

const ReviewOpenCard = z.object({
  ref: RefSchema,
  title: z.string(),
  status: StatusSchema,
  owner: HandleSchema.nullable(),
  last_event_at: TimestampSchema,
  stale: z.boolean().describe("doing with no event for the organization's stale days."),
  overdue: z.boolean().describe("waiting and its recheck day has come."),
});

export const ReviewObjectiveSchema = z.object({
  ref: ObjectiveRefSchema,
  title: z.string(),
  measure: z.string(),
  owner: HandleSchema,
  period_start: DaySchema,
  period_end: DaySchema,
  status: ObjectiveStatusSchema,
  outcome: ObjectiveOutcomeSchema.nullable(),
  done: z.array(ReviewDoneCard).describe("Linked cards done in the window, newest first."),
  open: z.array(ReviewOpenCard).describe("Linked open cards (inbox, todo, doing, waiting)."),
  counts: z.object({
    done: z.number().int().min(0),
    open: z.number().int().min(0),
    waiting: z.number().int().min(0),
    stale: z.number().int().min(0),
  }),
  last_event_at: TimestampSchema.nullable().describe("Latest event on a linked card; null without any."),
  idle_days: z
    .number()
    .int()
    .min(0)
    .describe("Days since the latest linked event (since creation when there is none)."),
  stalled: z.boolean().describe("Active and idle for 7 days or more."),
});

export const ReviewObjectivesOutput = z.object({
  project: ProjectSlugSchema,
  from: DaySchema,
  to: DaySchema,
  today: DaySchema,
  objectives: z
    .array(ReviewObjectiveSchema)
    .describe("Active objectives, then those closed in the window; each group by number."),
  without_objective: z
    .object({ count: z.number().int().min(0), cards: z.array(ReviewDoneCard) })
    .describe('"Without objective": cards of the project done in the window with no objective.'),
  stalled: z.array(ObjectiveRefSchema).describe('"Objetivos parados": active, no linked event in 7 days or more.'),
});
export type ReviewObjectivesOutput = z.infer<typeof ReviewObjectivesOutput>;

export const ObjectiveClosingSchema = z
  .object({
    ref: ObjectiveRefSchema,
    project: ProjectSlugSchema,
    title: z.string(),
    measure: z.string(),
    period_start: DaySchema,
    period_end: DaySchema,
    done_count: z.number().int().min(0).describe("Linked cards done (any time)."),
    open_count: z.number().int().min(0).describe("Linked cards still open."),
  })
  .describe("An active objective I own whose last day has come: propose its close.");

// ---------------------------------------------------------------- web read models

export const ObjectiveCardSchema = z
  .object({
    ref: RefSchema,
    title: z.string(),
    status: StatusSchema,
    owner: PersonSchema.nullable(),
    size: SizeSchema.nullable(),
    done_at: TimestampSchema.nullable(),
    last_event_at: TimestampSchema,
  })
  .describe("A card linked to an objective.");

export const ObjectiveItemSchema = z
  .object({
    ref: ObjectiveRefSchema,
    title: z.string(),
    measure: z.string(),
    owner: PersonSchema,
    period_start: DaySchema,
    period_end: DaySchema,
    status: ObjectiveStatusSchema,
    outcome: ObjectiveOutcomeSchema.nullable(),
    close_note: z.string().nullable(),
    close_link: z.string().nullable(),
    closed_at: TimestampSchema.nullable(),
    closed_by: PersonSchema.nullable(),
    done_count: z.number().int().min(0).describe("Linked done cards; a reference, never progress."),
    open_count: z.number().int().min(0),
    last_event_at: TimestampSchema.nullable().describe("Latest event on a linked card."),
    idle_days: z.number().int().min(0),
    stalled: z.boolean(),
    closing: z.boolean().describe("Active and its last day has come."),
  })
  .describe("An objective as the project and objective pages show it.");
export type ObjectiveItem = z.infer<typeof ObjectiveItemSchema>;

export const ProjectObjectivesQuery = z.object({
  slug: ProjectSlugSchema.describe("Project slug, case-insensitive."),
  status: ObjectiveStatusSchema.optional().describe("Only active or only closed; both by default."),
});
export type ProjectObjectivesQuery = z.infer<typeof ProjectObjectivesQuery>;

export const ProjectObjectivesResponse = z.object({
  project: ProjectRefSchema,
  timezone: z.string(),
  today: DaySchema,
  objectives: z
    .array(ObjectiveItemSchema.extend({ cards: z.array(ObjectiveCardSchema) }))
    .describe("Active first (by ref), then closed (latest closed first); each with its linked cards."),
});
export type ProjectObjectivesResponse = z.infer<typeof ProjectObjectivesResponse>;

export const ObjectiveEventSchema = z.object({
  id: z.uuid(),
  type: z.enum(["created", "field_changed", "closed"]),
  actor: PersonSchema,
  client: z.string(),
  data: z.record(z.string(), z.unknown()).nullable().describe("Snapshot, before/after, or the verdict."),
  created_at: TimestampSchema,
});

export const ObjectivePageInput = z.object({ ref: ObjectiveRefSchema });
export type ObjectivePageInput = z.infer<typeof ObjectivePageInput>;

export const ObjectivePageResponse = z.object({
  project: ProjectRefSchema,
  timezone: z.string(),
  today: DaySchema,
  objective: ObjectiveItemSchema,
  cards: z.array(ObjectiveCardSchema).describe("Linked cards: open first, then done (latest first), then discarded."),
  events: z.array(ObjectiveEventSchema).describe("History of the objective, newest first."),
});
export type ObjectivePageResponse = z.infer<typeof ObjectivePageResponse>;

/** The objectives block of the Projeto head. */
export const ProjectObjectivesBlockSchema = z.object({
  active: z.array(ObjectiveItemSchema).describe("Active objectives, by ref."),
  without_objective: z
    .object({
      open_count: z.number().int().min(0).describe("Open cards with no objective."),
      done_count: z.number().int().min(0).describe("Cards done in the last 14 days with no objective."),
      from: DaySchema,
      to: DaySchema,
    })
    .describe('"Without objective" counts.'),
  closed_count: z.number().int().min(0),
});
export type ProjectObjectivesBlock = z.infer<typeof ProjectObjectivesBlockSchema>;
