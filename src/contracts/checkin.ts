/** `check_in` sections 1-7 and the `check_out` day summary (spec "MCP surface"). */
import { z } from "zod";
import { CardSummarySchema, EventSchema } from "./cards";
import { ObjectiveClosingSchema, ObjectiveRefSchema } from "./objectives";
import {
  DaySchema,
  HandleSchema,
  ProjectSlugSchema,
  RefSchema,
  SizeSchema,
  StatusSchema,
  TimestampSchema,
} from "./common";

const CardHeader = z.object({
  ref: RefSchema,
  project: ProjectSlugSchema,
  title: z.string(),
  status: StatusSchema,
});

export const NewRequestSchema = CardHeader.extend({
  created_by: HandleSchema,
  requester: HandleSchema,
  created_at: TimestampSchema,
}).describe("A card where I am owner, created by someone else since my last check-in.");

export const MentionsSchema = CardHeader.extend({
  events: z
    .array(EventSchema)
    .describe("Updates by other people that mention me (@handle) since my last check-in, oldest first."),
}).describe("Updates that mention me on one card.");

export const FollowedUpdatesSchema = CardHeader.extend({
  events: z
    .array(EventSchema)
    .describe("Events by other people since my last check-in, oldest first; those in mentions are left out."),
}).describe("Updates on a card I follow.");

export const MineCardSchema = CardHeader.extend({
  objective: ObjectiveRefSchema.nullable().describe("Objective the card advances, if any."),
  done_when: z.string().nullable(),
  due_on: DaySchema.nullable(),
  updated_at: TimestampSchema,
}).describe("One of my cards in doing or todo.");

export const WaitingDueSchema = CardHeader.extend({
  waiting_for: z.string(),
  recheck_on: DaySchema,
}).describe("One of my waiting cards whose recheck_on is today or earlier.");

export const StaleCardSchema = CardHeader.extend({
  last_event_at: TimestampSchema,
  idle_business_days: z
    .number()
    .int()
    .min(0)
    .describe("Whole business days (weekends skipped) since the last event."),
}).describe("One of my doing cards with no event for stale_days business days.");

export const PendingItemSchema = z
  .discriminatedUnion("kind", [
    CardHeader.extend({
      kind: z.literal("request"),
      from: HandleSchema.describe("Who asked (the requester)."),
    }),
    CardHeader.extend({
      kind: z.literal("mention"),
      from: HandleSchema.describe("Who mentioned me."),
      text: z.string().describe("The latest update mentioning me on this card. Other people's content."),
      mentioned_at: TimestampSchema,
    }),
  ])
  .describe("An older item of the My day queue: a request or mention from before my last check-in.");

export const CheckInResponseSchema = z
  .object({
    day: DaySchema.describe("Today in the organization timezone."),
    since: TimestampSchema.nullable().describe("My previous check-in, null on the first one."),
    me: z
      .object({ handle: HandleSchema, display_name: z.string() })
      .describe('The person the agent acts for; owner "me" in search_cards means this handle.'),
    new_requests: z.array(NewRequestSchema),
    mentions: z.array(MentionsSchema).describe("Grouped by card."),
    followed_updates: z.array(FollowedUpdatesSchema).describe("Grouped by card."),
    mine: z.array(MineCardSchema).describe("doing first, then todo."),
    waiting_due: z.array(WaitingDueSchema),
    stale: z.array(StaleCardSchema),
    yesterday_open: z
      .boolean()
      .describe("True when the last day with my events has no check-out: offer to recover it."),
    attention_count: z
      .number()
      .int()
      .min(0)
      .describe(
        "The My day number: every item of my attention queue (overdue waits, requests, unanswered mentions on open cards, stale cards), whatever the date.",
      ),
    pending: z
      .array(PendingItemSchema)
      .describe(
        "Requests and mentions in my attention queue that are not already in new_requests or mentions (older than since), oldest first within each kind. Walk them after the new lists.",
      ),
    objectives_closing: z
      .array(ObjectiveClosingSchema)
      .describe(
        "Active objectives I own whose period_end is today or earlier: propose closing each (outcome and note), citing its cards.",
      ),
  })
  .describe("Check-in lists, in order.");
export type CheckInResponse = z.infer<typeof CheckInResponseSchema>;

export const CheckOutResponseSchema = z
  .object({
    day: DaySchema,
    projects: z
      .array(
        z.object({
          project: ProjectSlugSchema,
          cards: z.array(
            CardHeader.extend({
              events: z.array(EventSchema).describe("My events of the day on this card, oldest first."),
            }),
          ),
        }),
      )
      .describe("My events of the day, grouped by project and card."),
    done_by_size: z
      .object({
        small: z.number().int().min(0),
        medium: z.number().int().min(0),
        large: z.number().int().min(0),
      } satisfies Record<z.infer<typeof SizeSchema>, z.ZodNumber>)
      .describe("Count of cards I moved to done that day, by size."),
    doing_without_event_today: z
      .array(CardSummarySchema)
      .describe("My doing cards with no event that day: ask what is missing."),
  })
  .describe("Day summary.");
export type CheckOutResponse = z.infer<typeof CheckOutResponseSchema>;
