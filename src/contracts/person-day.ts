/**
 * A person's page (docs/ui/ds/app-v3.html "Meu dia", A2) and the team list ("Time", A8).
 * `GET /api/v1/me/day`, `GET /api/v1/people/:handle/day`, `GET /api/v1/people`. Read-only: none of
 * them records a check-in. Only cards the viewer can read appear.
 */
import { z } from "zod";
import { AttentionItemSchema } from "./attention";
import {
  DaySchema,
  HandleSchema,
  PersonSchema,
  ProjectRefSchema,
  RefSchema,
  StatusSchema,
  TimestampSchema,
} from "./common";
import { ObjectiveRefSchema } from "./objectives";
import { FeedCardEventSchema } from "./project-feed";

export const PersonDayInput = z.object({ handle: HandleSchema });
export type PersonDayInput = z.infer<typeof PersonDayInput>;

export const DayCardSchema = z
  .object({
    ref: RefSchema,
    title: z.string(),
    status: StatusSchema,
    project: ProjectRefSchema,
    latest_at: TimestampSchema.describe("Latest event on the card (its updated_at when it has none)."),
    done_when: z.string().nullable(),
    idle_business_days: z
      .number()
      .int()
      .min(0)
      .nullable()
      .describe("Doing only: business days since the latest event, org timezone."),
    stale: z.boolean().describe("Doing only: idle for the organization's stale_days or more."),
    waiting_for: z.string().nullable(),
    recheck_on: DaySchema.nullable(),
    days_overdue: z
      .number()
      .int()
      .min(0)
      .nullable()
      .describe("Waiting only: calendar days since recheck_on when it is today or earlier, else null."),
    due_on: DaySchema.nullable(),
    requester: PersonSchema.nullable().describe("Set when someone else asked for the card."),
    shared_with: z
      .array(PersonSchema)
      .describe("The card's other owner and co-owners, besides the person; empty when they do it alone."),
    asked_at: TimestampSchema.describe("When the card was created."),
    objective: ObjectiveRefSchema.nullable().describe("Objective the card advances, if any."),
  })
  .describe("An open card the person owns or co-owns.");
export type DayCard = z.infer<typeof DayCardSchema>;

export const RecordedEventSchema = z
  .object({
    ref: RefSchema,
    title: z.string(),
    project: ProjectRefSchema,
    event: FeedCardEventSchema,
  })
  .describe("One event the person wrote today.");
export type RecordedEvent = z.infer<typeof RecordedEventSchema>;

export const FollowedCardSchema = z
  .object({
    ref: RefSchema,
    title: z.string(),
    status: StatusSchema,
    project: ProjectRefSchema,
    owner: PersonSchema.nullable(),
    following_since: TimestampSchema,
    latest_by_other: FeedCardEventSchema.nullable().describe(
      "The latest event written by someone other than the person; null when there is none.",
    ),
  })
  .describe("An open card the person follows and does not own.");
export type FollowedCard = z.infer<typeof FollowedCardSchema>;

export const PersonDayResponse = z.object({
  day: DaySchema.describe("Today in the organization timezone."),
  timezone: z.string(),
  viewer: PersonSchema,
  person: PersonSchema,
  is_viewer: z.boolean(),
  attention: z
    .array(AttentionItemSchema)
    .describe("The viewer's attention queue on their own page; the person's own items otherwise."),
  open: z.object({
    doing: z.array(DayCardSchema).describe("Latest event first (stale cards end up last)."),
    waiting: z.array(DayCardSchema).describe("Earliest recheck first."),
    todo: z.array(DayCardSchema).describe("todo and inbox; earliest due first, then oldest."),
  }),
  recorded_today: z.array(RecordedEventSchema).describe("Newest first."),
  following: z.array(FollowedCardSchema).describe("Latest news first, at most 10."),
  check: z
    .object({
      checked_in_at: TimestampSchema.nullable().describe("First check-in today."),
      checked_out_at: TimestampSchema.nullable().describe("Latest check-out today."),
    })
    .nullable()
    .describe("The viewer's own check-in state today; null on someone else's page."),
});
export type PersonDayResponse = z.infer<typeof PersonDayResponse>;

export const TeamRowSchema = z.object({
  person: PersonSchema,
  doing: z
    .array(z.object({ ref: RefSchema, title: z.string() }))
    .max(2)
    .describe("Up to two doing cards, latest event first."),
  doing_count: z.number().int().min(0),
  waiting_count: z.number().int().min(0),
  projects: z.array(ProjectRefSchema).describe("Their projects the viewer can read, by name."),
});
export type TeamRow = z.infer<typeof TeamRowSchema>;

export const PeopleResponse = z
  .object({
    viewer: PersonSchema,
    people: z.array(TeamRowSchema).describe("The viewer first, then by name. No done counts, no ranking."),
  })
  .describe("Organization members the viewer shares a readable project with.");
export type PeopleResponse = z.infer<typeof PeopleResponse>;
