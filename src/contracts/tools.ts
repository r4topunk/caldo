/**
 * Input and output of the MCP tools (spec "MCP surface"). REST reuses the same schemas.
 * Inputs are `z.object`s; pass `.shape` where a raw shape is expected.
 */
import { z } from "zod";
import {
  CardSchema,
  CardSummarySchema,
  EventSchema,
  SubtaskSchema,
} from "./cards";
import { CardCitationsSchema } from "./card-mentions";
import { CheckInResponseSchema, CheckOutResponseSchema } from "./checkin";
import {
  DaySchema,
  PersonInputSchema,
  ProjectSlugSchema,
  RefSchema,
  SizeSchema,
  StatusSchema,
  UrlSchema,
  WorkstreamRefSchema,
  WorkstreamSlugSchema,
} from "./common";
import { STATUSES } from "@/domain/status";
import {
  CardObjectiveSchema,
  CreateObjectiveInput,
  CreateObjectiveOutput,
  ObjectiveChoiceSchema,
  ObjectiveInputSchema,
  ReviewObjectivesInput,
  ReviewObjectivesOutput,
  UpdateObjectiveInput,
  UpdateObjectiveOutput,
} from "./objectives";
import {
  JoinProjectInput,
  LeaveProjectInput,
  ListProjectsInput,
  ListProjectsOutput,
  ProjectMembershipOutput,
} from "./projects";

// ---------------------------------------------------------------- check_in

export const CheckInInput = z.object({}).describe("No input. Records a check-in for today.");
export type CheckInInput = z.infer<typeof CheckInInput>;
export const CheckInOutput = CheckInResponseSchema;
export type CheckInOutput = z.infer<typeof CheckInOutput>;

// ---------------------------------------------------------------- search_cards

export const SEARCH_LIMIT_MAX = 10;

export const SearchCardsInput = z.object({
  query: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Words to match in the title or definition. Search before creating a card."),
  project: ProjectSlugSchema.optional().describe(
    "Only cards of this project. The answer then also lists the project's workstreams and active objectives.",
  ),
  workstream: WorkstreamSlugSchema.optional().describe(
    'Only cards of this workstream ("frente"); needs project.',
  ),
  owner: PersonInputSchema.optional().describe(
    'Only cards this person owns or co-owns (handle, or a unique display name). "me" is the person you act for. An unknown handle is invalid_value listing the valid people.',
  ),
  status: StatusSchema.optional().describe("Only cards in this status."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(SEARCH_LIMIT_MAX)
    .optional()
    .describe(`Maximum number of cards, ${SEARCH_LIMIT_MAX} by default and at most.`),
});
export type SearchCardsInput = z.infer<typeof SearchCardsInput>;

export const SearchCardsOutput = z.object({
  cards: z.array(CardSummarySchema).max(SEARCH_LIMIT_MAX),
  total: z
    .number()
    .int()
    .min(0)
    .describe("Cards matching the filters before the limit; more than cards.length means some were left out."),
  workstreams: z
    .array(WorkstreamRefSchema)
    .optional()
    .describe(
      'Only when filtering by project: its active workstreams ("frentes"), the values create_card and update_card accept.',
    ),
  objectives: z
    .array(ObjectiveChoiceSchema)
    .optional()
    .describe(
      "Only when filtering by project: its active objectives, the only values create_card and update_card accept as objective.",
    ),
});
export type SearchCardsOutput = z.infer<typeof SearchCardsOutput>;

// ---------------------------------------------------------------- get_card

export const GET_CARD_EVENTS = 30;

export const GetCardInput = z.object({ ref: RefSchema });
export type GetCardInput = z.infer<typeof GetCardInput>;

export const GetCardOutput = z.object({
  card: CardSchema,
  objective: CardObjectiveSchema.nullable().describe("The objective the card advances, if any."),
  subtasks: z.array(SubtaskSchema).describe("Checklist, by position."),
  events: z
    .array(EventSchema)
    .max(GET_CARD_EVENTS)
    .describe(`Last ${GET_CARD_EVENTS} events, newest first.`),
  citations: CardCitationsSchema.describe(
    "Card refs written in text, both ways. A citation is not a link: it only records that the text names the card.",
  ),
});
export type GetCardOutput = z.infer<typeof GetCardOutput>;

// ---------------------------------------------------------------- create_card

/** A card cannot be created already discarded: there is no reason on create. */
export const CREATE_STATUSES = STATUSES.filter(
  (s): s is Exclude<(typeof STATUSES)[number], "discarded"> => s !== "discarded",
);

const DoneWhen = z
  .string()
  .min(1)
  .describe("One sentence: when the card counts as done. Required to enter doing.");
const WaitingFor = z
  .string()
  .min(1)
  .describe("What the card is waiting for. Required to enter waiting.");
const RecheckOn = DaySchema.describe(
  "Day to look at the card again, today or later in the organization timezone. Required to enter waiting.",
);
const Evidence = z
  .string()
  .min(1)
  .describe("Sentence or link proving it is done (merged PR, published post). Required to enter done.");
const On = DaySchema.describe(
  "Day the work happened (organization timezone), today or earlier. Pass it when the person tells it late (\"ontem terminei\"); today by default.",
);
const SizeRequired = SizeSchema.describe(
  "Activity size, required to enter done: small (up to one hour), medium (up to one day), large (more than one day or involves other people).",
);

export const CreateCardInput = z.object({
  project: ProjectSlugSchema,
  workstream: WorkstreamSlugSchema.optional(),
  title: z.string().describe("Verb + object, ideally up to three words (e.g. \"Revisar Mac minis\"); 3-120 characters."),
  owner: PersonInputSchema.optional().describe(
    "Who does it (handle, or a unique display name); must be a project member. Defaults to you.",
  ),
  co_owners: z
    .array(PersonInputSchema)
    .max(20)
    .optional()
    .describe(
      "Other people who share the work with the owner (handles, or unique display names); each must be a project member. They get the owner's rights, My day and check_in.",
    ),
  requester: PersonInputSchema.optional().describe("Who asked for it (handle, or a unique display name). Defaults to you."),
  status: z
    .enum(CREATE_STATUSES)
    .optional()
    .describe(
      "Initial status, inbox by default. Use done to record finished work in one call (needs evidence and size).",
    ),
  definition: z.string().optional().describe("Free text describing the card."),
  done_when: DoneWhen.optional(),
  waiting_for: WaitingFor.optional(),
  recheck_on: RecheckOn.optional(),
  evidence: Evidence.optional(),
  size: SizeRequired.optional(),
  due_on: DaySchema.optional().describe("Optional deadline."),
  objective: ObjectiveInputSchema.optional().describe(
    "Active objective of the same project this card advances, by ref (SOLAR-O1), short ref (O1) or title (search_cards with project lists them). Optional; only after asking the person.",
  ),
  on: On.optional(),
});
export type CreateCardInput = z.infer<typeof CreateCardInput>;
export const CreateCardOutput = CardSchema;
export type CreateCardOutput = z.infer<typeof CreateCardOutput>;

// ---------------------------------------------------------------- log_update

export const LogUpdateInput = z.object({
  ref: RefSchema,
  text: z
    .string()
    .min(1)
    .max(5000)
    .describe(
      "What happened: results and a link, not command output or configuration values. @handle mentions a person who reads the card's project.",
    ),
  link: UrlSchema.optional(),
  on: On.optional(),
});
export type LogUpdateInput = z.infer<typeof LogUpdateInput>;
export const LogUpdateOutput = EventSchema;
export type LogUpdateOutput = z.infer<typeof LogUpdateOutput>;

// ---------------------------------------------------------------- set_status

export const SetStatusInput = z.object({
  ref: RefSchema,
  status: StatusSchema.describe(
    "Target status. Any transition is allowed when the target's required fields are present.",
  ),
  done_when: DoneWhen.optional(),
  waiting_for: WaitingFor.optional(),
  recheck_on: RecheckOn.optional(),
  evidence: Evidence.optional(),
  size: SizeRequired.optional(),
  reason: z.string().min(1).optional().describe("Why the card is discarded. Required to discard."),
  on: On.optional(),
});
export type SetStatusInput = z.infer<typeof SetStatusInput>;
export const SetStatusOutput = CardSchema;
export type SetStatusOutput = z.infer<typeof SetStatusOutput>;

// ---------------------------------------------------------------- update_card

export const UpdateCardInput = z.object({
  ref: RefSchema,
  title: z.string().optional().describe("Verb + object, ideally up to three words (e.g. \"Revisar Mac minis\"); 3-120 characters."),
  workstream: WorkstreamSlugSchema.nullable()
    .optional()
    .describe('Workstream ("frente") of the card\'s project; null removes it.'),
  definition: z.string().nullable().optional().describe("Free text; null clears it."),
  done_when: z.string().min(1).optional().describe("One sentence: when the card counts as done."),
  owner: PersonInputSchema.nullable()
    .optional()
    .describe("New owner (handle, or a unique display name); must be a project member. null removes the owner (inbox only)."),
  co_owners: z
    .array(PersonInputSchema)
    .max(20)
    .optional()
    .describe(
      "The full new list of co-owners (replaces the current one; [] removes them all). Each must be a project member; the owner is never a co-owner.",
    ),
  requester: PersonInputSchema.optional().describe("New requester (handle, or a unique display name)."),
  due_on: DaySchema.nullable().optional().describe("Deadline; null clears it."),
  start_on: DaySchema.nullable().optional().describe("Planned start day; null clears it."),
  priority: z.number().int().nullable().optional().describe("Priority; null clears it."),
  objective: ObjectiveInputSchema.nullable()
    .optional()
    .describe(
      "Active objective of the card's project it advances, by ref (SOLAR-O1), short ref (O1) or title; null unlinks it. Only after asking the person.",
    ),
});
export type UpdateCardInput = z.infer<typeof UpdateCardInput>;
export const UpdateCardOutput = CardSchema;
export type UpdateCardOutput = z.infer<typeof UpdateCardOutput>;

// ---------------------------------------------------------------- check_out

export const CheckOutInput = z.object({
  day: DaySchema.optional().describe("Day to summarize, today in the organization timezone by default."),
});
export type CheckOutInput = z.infer<typeof CheckOutInput>;
export const CheckOutOutput = CheckOutResponseSchema;
export type CheckOutOutput = z.infer<typeof CheckOutOutput>;

// ---------------------------------------------------------------- registry

/** The eight v0 tools, by MCP name. */
export const V0_TOOLS = {
  check_in: { input: CheckInInput, output: CheckInOutput },
  search_cards: { input: SearchCardsInput, output: SearchCardsOutput },
  get_card: { input: GetCardInput, output: GetCardOutput },
  create_card: { input: CreateCardInput, output: CreateCardOutput },
  log_update: { input: LogUpdateInput, output: LogUpdateOutput },
  set_status: { input: SetStatusInput, output: SetStatusOutput },
  update_card: { input: UpdateCardInput, output: UpdateCardOutput },
  check_out: { input: CheckOutInput, output: CheckOutOutput },
} as const;
export type V0ToolName = keyof typeof V0_TOOLS;

/** Objective tools (spec "Objectives"). */
export const OBJECTIVE_TOOLS = {
  create_objective: { input: CreateObjectiveInput, output: CreateObjectiveOutput },
  update_objective: { input: UpdateObjectiveInput, output: UpdateObjectiveOutput },
  review_objectives: { input: ReviewObjectivesInput, output: ReviewObjectivesOutput },
} as const;

/** Project directory tools (spec "Project directory", CALDO-48). */
export const PROJECT_TOOLS = {
  list_projects: { input: ListProjectsInput, output: ListProjectsOutput },
  join_project: { input: JoinProjectInput, output: ProjectMembershipOutput },
  leave_project: { input: LeaveProjectInput, output: ProjectMembershipOutput },
} as const;

/** Every MCP tool, by name. */
export const MCP_TOOLS = { ...V0_TOOLS, ...OBJECTIVE_TOOLS, ...PROJECT_TOOLS } as const;
export type ToolName = keyof typeof MCP_TOOLS;
