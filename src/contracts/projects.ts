/**
 * Project directory (CALDO-48): the projects a person can see, joining and leaving them. Open
 * projects are listed to every org member; private ones only to their members and org admins.
 * Shared by REST (/api/v1/projects) and the MCP tools list_projects, join_project, leave_project.
 */
import { z } from "zod";
import { ProjectRoleSchema } from "./admin";
import { ProjectRefSchema, ProjectSlugSchema } from "./common";

export const DirectoryProjectSchema = ProjectRefSchema.extend({
  private: z.boolean().describe("Private: listed only to its members (and org admins); nobody joins it alone."),
  role: ProjectRoleSchema.nullable()
    .describe("Your role in the project, null when you are not a member (you do not read its cards yet)."),
  can_join: z.boolean().describe("You can join it now with join_project."),
  member_count: z.number().int().min(0),
  open_count: z.number().int().min(0).describe("Cards in inbox, todo, doing or waiting."),
});
export type DirectoryProject = z.infer<typeof DirectoryProjectSchema>;

export const ListProjectsInput = z
  .object({})
  .describe("No input. Lists the organization's projects you can see, yours first.");
export type ListProjectsInput = z.infer<typeof ListProjectsInput>;

export const ListProjectsOutput = z.object({
  projects: z
    .array(DirectoryProjectSchema)
    .describe("Projects you belong to, then the ones you can join, each group by name. Personal and archived projects are left out."),
});
export type ListProjectsOutput = z.infer<typeof ListProjectsOutput>;

export const JoinProjectInput = z.object({
  project: ProjectSlugSchema.describe("Slug of the project to join (from list_projects)."),
});
export type JoinProjectInput = z.infer<typeof JoinProjectInput>;

export const LeaveProjectInput = z.object({
  project: ProjectSlugSchema.describe("Slug of the project to leave."),
});
export type LeaveProjectInput = z.infer<typeof LeaveProjectInput>;

/** join_project and leave_project answer with the project as it is for you afterwards. */
export const ProjectMembershipOutput = z.object({ project: DirectoryProjectSchema });
export type ProjectMembershipOutput = z.infer<typeof ProjectMembershipOutput>;
