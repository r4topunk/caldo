/**
 * Read model of the web card page (`/c/[ref]`, docs/ui/ds/pastel.md "Card page header"): the card
 * with people and project as the UI shows them, and its whole timeline in the feed's event shape.
 */
import { z } from "zod";
import {
  DaySchema,
  PersonSchema,
  ProjectRefSchema,
  RefSchema,
  SizeSchema,
  StatusSchema,
  TimestampSchema,
  WorkstreamRefSchema,
} from "./common";
import { CardCitationsSchema } from "./card-mentions";
import { ObjectiveItemSchema } from "./objectives";
import { FeedCardEventSchema, LinkChipSchema, OUTCOMES } from "./project-feed";

export const CardPageResponse = z.object({
  today: DaySchema.describe("Today in the organization timezone (for the live wait state)."),
  timezone: z.string(),
  viewer: PersonSchema,
  project: ProjectRefSchema,
  workstream: WorkstreamRefSchema.nullable().describe("The card's workstream (\"frente\"), if any."),
  objective: ObjectiveItemSchema.nullable().describe("The objective the card advances, if any."),
  project_has_objectives: z
    .boolean()
    .describe("True when the project has or had any objective; the page shows the objective line only then."),
  project_has_active_objectives: z
    .boolean()
    .describe("True when the project has an active objective; the page offers the agent phrase to link one only then."),
  card: z.object({
    ref: RefSchema,
    title: z.string(),
    definition: z.string().nullable(),
    status: StatusSchema,
    outcome: z.enum(OUTCOMES),
    owner: PersonSchema.nullable(),
    co_owners: z.array(PersonSchema).describe("People who share the work with the owner."),
    requester: PersonSchema,
    due_on: DaySchema.nullable(),
    done_when: z.string().nullable(),
    waiting_for: z.string().nullable(),
    recheck_on: DaySchema.nullable(),
    evidence: z.string().nullable().describe("Done evidence when it is a sentence (a URL is a chip)."),
    evidence_link: LinkChipSchema.nullable().describe("Done evidence when it is a URL."),
    size: SizeSchema.nullable(),
    started_at: TimestampSchema.nullable().describe("First time it entered doing."),
    created_at: TimestampSchema,
    created_via: z.string().describe("Client label the card was created with."),
  }),
  subtasks: z
    .array(z.object({ id: z.uuid(), title: z.string(), done: z.boolean() }))
    .describe("Checklist by position (read-only here)."),
  followers: z.array(PersonSchema).describe("Who follows the card, earliest first."),
  events: z.array(FeedCardEventSchema).describe("Every event of the card, newest first."),
  links: z.array(LinkChipSchema).describe("Links of every event, deduplicated, newest first."),
  citations: CardCitationsSchema,
});
export type CardPageResponse = z.infer<typeof CardPageResponse>;
