/** Card-to-card citations: refs written in a card's text (`cites`) and cards whose text cites it (`cited_by`). */
import { z } from "zod";
import { RefSchema, StatusSchema } from "./common";

export const CardCitationSchema = z.object({
  ref: RefSchema,
  title: z.string(),
  status: StatusSchema,
});
export type CardCitation = z.infer<typeof CardCitationSchema>;

export const CardCitationsSchema = z.object({
  cites: z
    .array(CardCitationSchema)
    .describe("Cards this card's text cites (definition, done_when, waiting_for, evidence, updates), first cited first."),
  cited_by: z
    .array(CardCitationSchema)
    .describe("Cards whose text cites this card, most recent citation first. Only cards the reader can read."),
});
export type CardCitations = z.infer<typeof CardCitationsSchema>;
