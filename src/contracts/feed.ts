/** `/feed` page and `GET /api/v1/feed`: events newest first, filter by project and person. */
import { z } from "zod";
import { EventSchema } from "./cards";
import { HandleSchema, ProjectSlugSchema } from "./common";

export const FEED_LIMIT_DEFAULT = 50;
export const FEED_LIMIT_MAX = 100;

export const FeedQuery = z.object({
  project: ProjectSlugSchema.optional().describe("Only events of this project."),
  person: HandleSchema.optional().describe("Only events written by this person."),
  cursor: z.string().min(1).optional().describe("Opaque cursor from next_cursor of the previous page."),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(FEED_LIMIT_MAX)
    .optional()
    .describe(`Page size, ${FEED_LIMIT_DEFAULT} by default.`),
});
export type FeedQuery = z.infer<typeof FeedQuery>;

export const FeedEventSchema = EventSchema.extend({
  project: ProjectSlugSchema,
  card_title: z.string(),
});
export type FeedEvent = z.infer<typeof FeedEventSchema>;

export const FeedResponse = z.object({
  events: z.array(FeedEventSchema).describe("Newest first."),
  next_cursor: z.string().nullable().describe("Pass as cursor for the next page; null at the end."),
});
export type FeedResponse = z.infer<typeof FeedResponse>;
