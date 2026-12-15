/**
 * Shared Zod building blocks. Descriptions are EN because agents read them.
 * Dates are ISO strings: `YYYY-MM-DD` for day fields, ISO 8601 with offset for instants.
 */
import { z } from "zod";
import { ERROR_CODES } from "@/domain/errors";
import { SIZES } from "@/domain/size";
import { STATUSES } from "@/domain/status";

export const RefSchema = z
  .string()
  .regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-\d+$/, "Expected a card ref like SOLAR-42")
  .describe("Card reference: project slug in upper case, a dash and the card number (e.g. SOLAR-42).");

export const HandleSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, "Expected a person handle without @")
  .describe("Person handle without @ (e.g. ralf).");

/**
 * A person named in a tool input (owner, requester): the handle, or the display name the person
 * sees in Caldo when only one person has it. Free text so a name with spaces or accents reaches
 * the service, which answers an unknown person with the valid people.
 */
export const PersonInputSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .describe("Person handle without @ (e.g. ralf); the person's exact display name also works.");

export const ProjectSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .describe("Project slug (e.g. solar). Ask the person when the project is not obvious.");

export const DaySchema = z.iso.date().describe("Calendar day, YYYY-MM-DD.");

export const TimestampSchema = z.iso
  .datetime({ offset: true })
  .describe("Instant, ISO 8601 with offset (e.g. 2026-11-10T14:00:00.000Z).");

export const StatusSchema = z
  .enum(STATUSES)
  .describe(
    "Card status: inbox (idea or request, no commitment), todo, doing, waiting, done, discarded.",
  );

export const SizeSchema = z
  .enum(SIZES)
  .describe(
    "Activity size: small (up to one hour), medium (up to one day), large (more than one day or involves other people). Propose it and let the person confirm.",
  );

export const UrlSchema = z.url().describe("Link (http or https URL).");

export const CaldoErrorSchema = z
  .object({
    code: z.enum(ERROR_CODES),
    message: z.string().describe("Human-readable message in English."),
    missing: z
      .array(z.string())
      .optional()
      .describe("Every missing field at once, by API name. Present for missing_fields."),
  })
  .describe("Error returned by every tool and REST route.");
export type CaldoErrorOutput = z.infer<typeof CaldoErrorSchema>;

export const PersonSchema = z
  .object({
    handle: HandleSchema,
    name: z.string().describe("Display name (the GitHub name)."),
    avatar_url: z.string().nullable().describe("Photo URL; null shows initials."),
    is_agent: z
      .literal(true)
      .optional()
      .describe("Present (true) only for an agent member: created by an org admin, acts through tokens."),
  })
  .describe("A person as the UI shows them.");
export type Person = z.infer<typeof PersonSchema>;

export const ProjectRefSchema = z
  .object({
    id: z.uuid(),
    slug: ProjectSlugSchema,
    name: z.string(),
    icon_url: z.string().nullable().describe("Square icon URL; null shows a monogram."),
  })
  .describe("A project as the UI shows it.");
export type ProjectRef = z.infer<typeof ProjectRefSchema>;

export const WorkstreamSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .describe(
    'Workstream ("frente") of the card inside its project, by slug or name (e.g. portal). Only one of the project\'s existing workstreams; ask the person when it is not obvious.',
  );

export const WorkstreamRefSchema = z
  .object({
    slug: z.string().describe("Lower case, derived from the name (e.g. portal)."),
    name: z.string().describe("As people say it (e.g. Portal)."),
  })
  .describe('A workstream ("frente"): a long-lived line of work inside a project.');
export type WorkstreamRef = z.infer<typeof WorkstreamRefSchema>;
