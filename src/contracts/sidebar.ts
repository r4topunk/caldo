/**
 * The app shell's sidebar (docs/ui/ds/app-v3.html): who is viewing, the projects they read with
 * open-card counts, the attention count and the agent status line. One service call per page.
 */
import { z } from "zod";
import { PersonSchema, ProjectRefSchema, TimestampSchema } from "./common";

export const SidebarProjectSchema = ProjectRefSchema.extend({
  open_count: z.number().int().min(0).describe("Cards in inbox, todo, doing or waiting."),
});
export type SidebarProject = z.infer<typeof SidebarProjectSchema>;

export const SidebarAgentSchema = z
  .object({
    client_label: z.string().nullable().describe("Client the credential was labeled with (e.g. claude-code)."),
    last_used_at: TimestampSchema,
  })
  .describe("The viewer's most recently used agent credential.");
export type SidebarAgent = z.infer<typeof SidebarAgentSchema>;

export const SidebarResponse = z.object({
  viewer: PersonSchema,
  organization: z.object({ slug: z.string(), name: z.string() }),
  is_admin: z.boolean().describe("Org admin: sees the Administration screen."),
  attention_count: z.number().int().min(0).describe("Items in the viewer's attention queue today."),
  open_count: z.number().int().min(0).describe("Open cards the viewer can read."),
  projects: z
    .array(SidebarProjectSchema)
    .describe("Projects the viewer reads (all for an org admin), not archived, by name."),
  agent: SidebarAgentSchema.nullable().describe("Null when no agent credential was ever used."),
});
export type SidebarResponse = z.infer<typeof SidebarResponse>;
