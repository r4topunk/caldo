/**
 * `GET /api/v1/me/attention`: the viewer's "Pede atenção" queue. Read-only (unlike `check_in`, it
 * records nothing), computed for today in the organization timezone.
 */
import { z } from "zod";
import {
  DaySchema,
  PersonSchema,
  ProjectRefSchema,
  RefSchema,
  StatusSchema,
  TimestampSchema,
} from "./common";

export const ATTENTION_KINDS = ["overdue_wait", "request", "mention", "stale"] as const;

const AttentionCard = z.object({
  ref: RefSchema,
  title: z.string(),
  status: StatusSchema,
  project: ProjectRefSchema,
  mine: z.boolean().describe("True when the viewer owns the card."),
});

export const OverdueWaitSchema = AttentionCard.extend({
  kind: z.literal("overdue_wait"),
  owner: PersonSchema.nullable(),
  waiting_for: z.string(),
  recheck_on: DaySchema,
  days_overdue: z
    .number()
    .int()
    .min(0)
    .describe("Calendar days since recheck_on; 0 when the recheck day is today."),
}).describe("A waiting card in the viewer's reach whose recheck_on is today or earlier.");

export const RequestToMeSchema = AttentionCard.extend({
  kind: z.literal("request"),
  from: PersonSchema.describe("Who asked (the requester)."),
  asked_at: TimestampSchema.describe("When the card was created."),
}).describe("A card someone asked of the viewer, still in inbox or todo, with no event by the viewer.");

export const MentionAttentionSchema = AttentionCard.extend({
  kind: z.literal("mention"),
  from: PersonSchema.describe("Who mentioned the person."),
  text: z.string().describe("The update that mentions them. Other people's content."),
  mentioned_at: TimestampSchema.describe("When the update was recorded."),
}).describe(
  "The latest update mentioning the person (@handle) on a card, with no event by them on that card since.",
);

export const StaleAttentionSchema = AttentionCard.extend({
  kind: z.literal("stale"),
  owner: PersonSchema.nullable(),
  last_event_at: TimestampSchema,
  idle_business_days: z.number().int().min(0),
}).describe("A doing card in the viewer's reach with no event for stale_days business days.");

export const AttentionItemSchema = z.discriminatedUnion("kind", [
  OverdueWaitSchema,
  RequestToMeSchema,
  MentionAttentionSchema,
  StaleAttentionSchema,
]);
export type AttentionItem = z.infer<typeof AttentionItemSchema>;

export const AttentionResponse = z
  .object({
    day: DaySchema.describe("Today in the organization timezone."),
    items: z
      .array(AttentionItemSchema)
      .describe(
        "overdue_wait, then request, then mention, then stale; within overdue_wait and stale the viewer's own cards first.",
      ),
  })
  .describe("The viewer's attention queue.");
export type AttentionResponse = z.infer<typeof AttentionResponse>;
