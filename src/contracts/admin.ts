/**
 * Administração (A6, A7): people, org roles, projects, project members and roles, organization
 * settings. The one place where the web UI writes. REST mirrors live under /api/v1/admin.
 */
import { z } from "zod";
import {
  HandleSchema,
  PersonSchema,
  ProjectRefSchema,
  ProjectSlugSchema,
  TimestampSchema,
  WorkstreamRefSchema,
} from "./common";
import { ClientLabelSchema } from "./tokens";

export const ORG_ROLES = ["admin", "member"] as const;
export const PROJECT_ROLES = ["lead", "member", "viewer"] as const;

export const OrgRoleSchema = z.enum(ORG_ROLES).describe("Organization role.");
export const ProjectRoleSchema = z.enum(PROJECT_ROLES).describe("Role in a project.");

/** A handle as typed by a person: a leading @ is dropped. */
const TypedHandle = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().replace(/^@/, "") : v),
  HandleSchema,
);

/** New project slug: upper case letters and digits, used in card refs (SOLAR-42). */
export const NewProjectSlugSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
  z
    .string()
    .regex(/^[A-Z][A-Z0-9]{1,19}$/, "Use 2 to 20 letters or digits, starting with a letter")
    .describe("Project slug in upper case (e.g. BIRCH); prefix of every card ref."),
);

// ---------------------------------------------------------------- agent state (A7)

export const AGENT_STATES = ["not_joined", "no_agent", "connected"] as const;

export const AgentStateSchema = z
  .object({
    state: z
      .enum(AGENT_STATES)
      .describe("not_joined: never logged in; no_agent: logged in, no agent credential used; connected."),
    clients: z
      .array(z.string())
      .describe("Client labels in use, most recent first (connected only)."),
    last_used_at: TimestampSchema.nullable(),
  })
  .describe("A person's agent state, visible to org admins only.");
export type AgentState = z.infer<typeof AgentStateSchema>;

// ---------------------------------------------------------------- people

export const AdminProjectRoleSchema = z.object({
  project: ProjectRefSchema,
  role: ProjectRoleSchema,
});

export const AdminPersonSchema = z.object({
  person: PersonSchema,
  role: OrgRoleSchema,
  projects: z.array(AdminProjectRoleSchema).describe("Memberships in projects that are not archived."),
  agent: AgentStateSchema,
});
export type AdminPerson = z.infer<typeof AdminPersonSchema>;

export const ListPeopleOutput = z.object({ people: z.array(AdminPersonSchema) });
export type ListPeopleOutput = z.infer<typeof ListPeopleOutput>;

export const AddPersonInput = z.object({
  handle: TypedHandle.describe("GitHub login of the person (with or without @)."),
  projects: z
    .array(ProjectSlugSchema)
    .max(50)
    .optional()
    .describe("Projects to add the person to as member."),
});
export type AddPersonInput = z.infer<typeof AddPersonInput>;

export const SetOrgRoleInput = z.object({ handle: TypedHandle, role: OrgRoleSchema });
export type SetOrgRoleInput = z.infer<typeof SetOrgRoleInput>;

export const RemovePersonInput = z.object({ handle: TypedHandle });
export type RemovePersonInput = z.infer<typeof RemovePersonInput>;

// ---------------------------------------------------------------- agent members

export const CreateAgentInput = z.object({
  handle: TypedHandle.describe("Handle of the agent (e.g. revisor); it shares the namespace of people."),
  display_name: z.string().trim().min(1).max(64).describe("Name shown next to its events."),
  avatar_url: z.url().optional().describe("Photo URL; initials when absent."),
  role: OrgRoleSchema.optional().describe("Organization role; member by default."),
  projects: z
    .array(ProjectSlugSchema)
    .max(50)
    .optional()
    .describe("Projects to add the agent to as member."),
});
export type CreateAgentInput = z.infer<typeof CreateAgentInput>;

export const AgentTokensInput = z.object({ handle: TypedHandle });
export type AgentTokensInput = z.infer<typeof AgentTokensInput>;

export const CreateAgentTokenInput = z.object({
  handle: TypedHandle,
  name: z.string().trim().min(1).max(64).describe("Name to recognize the token later."),
  client_label: ClientLabelSchema.optional().describe("Recorded on every event as client; the agent handle by default."),
});
export type CreateAgentTokenInput = z.infer<typeof CreateAgentTokenInput>;

export const RevokeAgentTokenInput = z.object({ handle: TypedHandle, id: z.uuid() });
export type RevokeAgentTokenInput = z.infer<typeof RevokeAgentTokenInput>;

// ---------------------------------------------------------------- projects

export const AdminProjectSchema = ProjectRefSchema.extend({
  archived: z.boolean(),
  private: z.boolean().describe("Listed only to its members (and org admins); nobody joins it alone."),
  leads: z.array(PersonSchema),
  member_count: z.number().int().min(0),
  open_count: z.number().int().min(0),
  has_cards: z.boolean().describe("Once true, the slug can no longer change."),
});
export type AdminProject = z.infer<typeof AdminProjectSchema>;

export const ListAdminProjectsOutput = z.object({
  projects: z
    .array(AdminProjectSchema)
    .describe("Every project for an org admin; for a lead, the projects they lead."),
  can_manage_org: z.boolean().describe("Org admin: may create, rename, archive projects."),
});
export type ListAdminProjectsOutput = z.infer<typeof ListAdminProjectsOutput>;

export const CreateProjectInput = z.object({
  slug: NewProjectSlugSchema,
  name: z.string().trim().min(1).max(64),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInput>;

export const UpdateProjectInput = z.object({
  slug: ProjectSlugSchema.describe("Current slug."),
  name: z.string().trim().min(1).max(64).optional(),
  new_slug: NewProjectSlugSchema.optional().describe("Only while the project has no cards."),
  icon_url: z.url().nullable().optional().describe("Square icon URL; null removes it."),
  archived: z.boolean().optional(),
  private: z.boolean().optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInput>;

export const ProjectMembersInput = z.object({ slug: ProjectSlugSchema });
export type ProjectMembersInput = z.infer<typeof ProjectMembersInput>;

export const ProjectMembersOutput = z.object({
  project: AdminProjectSchema,
  members: z.array(z.object({ person: PersonSchema, role: ProjectRoleSchema })),
  candidates: z.array(PersonSchema).describe("Organization people not in the project yet."),
});
export type ProjectMembersOutput = z.infer<typeof ProjectMembersOutput>;

export const SetProjectMemberInput = z.object({
  slug: ProjectSlugSchema,
  handle: TypedHandle,
  role: ProjectRoleSchema,
});
export type SetProjectMemberInput = z.infer<typeof SetProjectMemberInput>;

export const RemoveProjectMemberInput = z.object({ slug: ProjectSlugSchema, handle: TypedHandle });
export type RemoveProjectMemberInput = z.infer<typeof RemoveProjectMemberInput>;

// ---------------------------------------------------------------- workstreams

/** A workstream as Administração lists it. */
export const AdminWorkstreamSchema = WorkstreamRefSchema.extend({
  archived: z.boolean(),
  open_count: z.number().int().min(0).describe("Open cards of the workstream."),
});
export type AdminWorkstream = z.infer<typeof AdminWorkstreamSchema>;

const WorkstreamName = z.string().trim().min(1).max(40).describe("Workstream name (e.g. Portal).");

export const ListWorkstreamsInput = z.object({ slug: ProjectSlugSchema });
export type ListWorkstreamsInput = z.infer<typeof ListWorkstreamsInput>;

export const ListWorkstreamsOutput = z.object({
  workstreams: z.array(AdminWorkstreamSchema).describe("Active first, then archived; by name."),
});
export type ListWorkstreamsOutput = z.infer<typeof ListWorkstreamsOutput>;

export const CreateWorkstreamInput = z.object({ slug: ProjectSlugSchema, name: WorkstreamName });
export type CreateWorkstreamInput = z.infer<typeof CreateWorkstreamInput>;

export const UpdateWorkstreamInput = z.object({
  slug: ProjectSlugSchema,
  workstream: z.string().min(1).max(64).describe("Current workstream slug."),
  name: WorkstreamName.optional().describe("New name; the slug follows it."),
  archived: z.boolean().optional(),
});
export type UpdateWorkstreamInput = z.infer<typeof UpdateWorkstreamInput>;

// ---------------------------------------------------------------- organization

export const OrgSettingsSchema = z.object({
  slug: z.string(),
  name: z.string(),
  timezone: z.string().describe("IANA time zone (e.g. America/Sao_Paulo)."),
  stale_days: z.number().int().min(1).max(30),
});
export type OrgSettings = z.infer<typeof OrgSettingsSchema>;

export const UpdateOrgInput = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  timezone: z.string().trim().min(1).max(64).optional().describe("IANA time zone name."),
  stale_days: z.coerce.number().int().min(1).max(30).optional(),
});
export type UpdateOrgInput = z.infer<typeof UpdateOrgInput>;
