/**
 * /api/v1/admin: REST mirror of the Administração screen (A6), same services and contracts.
 * Session cookie only, like personal tokens: an agent token must not be able to add people or
 * change roles.
 */
import { Hono, type Context } from "hono";
import {
  AddPersonInput,
  AgentTokensInput,
  CreateAgentInput,
  CreateAgentTokenInput,
  RevokeAgentTokenInput,
  CreateProjectInput,
  CreateWorkstreamInput,
  ListWorkstreamsInput,
  ProjectMembersInput,
  RemovePersonInput,
  RemoveProjectMemberInput,
  SetOrgRoleInput,
  SetProjectMemberInput,
  UpdateOrgInput,
  UpdateProjectInput,
  UpdateWorkstreamInput,
} from "@/contracts";
import { getRequestDb, requireSession, type AuthEnv } from "@/server/auth";
import {
  addPerson,
  createAgent,
  createAgentToken,
  listAgentTokens,
  revokeAgentToken,
  createProject,
  createWorkstream,
  getOrgSettings,
  getProjectMembers,
  listAdminProjects,
  listPeople,
  listWorkstreams,
  removePerson,
  removeProjectMember,
  setOrgRole,
  setProjectMember,
  updateOrg,
  updateProject,
  updateWorkstream,
} from "@/services/admin";
import type { Ctx } from "@/services/context";
import { onApiError, parse, readJson } from "./errors";

function ctxOf(c: Context<AuthEnv>): Ctx {
  return { db: getRequestDb(c), actor: c.get("actor") };
}

export const adminApi = new Hono<AuthEnv>();

adminApi.onError(onApiError);
adminApi.use("*", requireSession);

// ---------------------------------------------------------------- people

adminApi.get("/people", async (c) => c.json(await listPeople(ctxOf(c))));

adminApi.post("/people", async (c) => {
  const input = parse(AddPersonInput, await readJson(c));
  return c.json(await addPerson(ctxOf(c), input), 201);
});

adminApi.patch("/people/:handle", async (c) => {
  const input = parse(SetOrgRoleInput, { ...(await readJson(c)), handle: c.req.param("handle") });
  return c.json(await setOrgRole(ctxOf(c), input));
});

adminApi.delete("/people/:handle", async (c) => {
  const input = parse(RemovePersonInput, { handle: c.req.param("handle") });
  return c.json(await removePerson(ctxOf(c), input));
});

// ---------------------------------------------------------------- agent members
// Listed, re-roled and removed through /people like everyone else.

adminApi.post("/agents", async (c) => {
  const input = parse(CreateAgentInput, await readJson(c));
  return c.json(await createAgent(ctxOf(c), input), 201);
});

adminApi.get("/agents/:handle/tokens", async (c) => {
  const input = parse(AgentTokensInput, { handle: c.req.param("handle") });
  return c.json(await listAgentTokens(ctxOf(c), input));
});

/** Body `{ name, client_label? }`; the secret is in the response, once. */
adminApi.post("/agents/:handle/tokens", async (c) => {
  const input = parse(CreateAgentTokenInput, { ...(await readJson(c)), handle: c.req.param("handle") });
  return c.json(await createAgentToken(ctxOf(c), input), 201);
});

adminApi.delete("/agents/:handle/tokens/:id", async (c) => {
  const input = parse(RevokeAgentTokenInput, { handle: c.req.param("handle"), id: c.req.param("id") });
  return c.json(await revokeAgentToken(ctxOf(c), input));
});

// ---------------------------------------------------------------- projects

adminApi.get("/projects", async (c) => c.json(await listAdminProjects(ctxOf(c))));

adminApi.post("/projects", async (c) => {
  const input = parse(CreateProjectInput, await readJson(c));
  return c.json(await createProject(ctxOf(c), input), 201);
});

adminApi.patch("/projects/:slug", async (c) => {
  const input = parse(UpdateProjectInput, { ...(await readJson(c)), slug: c.req.param("slug") });
  return c.json(await updateProject(ctxOf(c), input));
});

adminApi.get("/projects/:slug/members", async (c) => {
  const input = parse(ProjectMembersInput, { slug: c.req.param("slug") });
  return c.json(await getProjectMembers(ctxOf(c), input));
});

/** Adds the person to the project or changes their role: body `{ role }`. */
adminApi.put("/projects/:slug/members/:handle", async (c) => {
  const input = parse(SetProjectMemberInput, {
    ...(await readJson(c)),
    slug: c.req.param("slug"),
    handle: c.req.param("handle"),
  });
  return c.json(await setProjectMember(ctxOf(c), input));
});

adminApi.delete("/projects/:slug/members/:handle", async (c) => {
  const input = parse(RemoveProjectMemberInput, { slug: c.req.param("slug"), handle: c.req.param("handle") });
  return c.json(await removeProjectMember(ctxOf(c), input));
});

// ---------------------------------------------------------------- workstreams

adminApi.get("/projects/:slug/workstreams", async (c) => {
  const input = parse(ListWorkstreamsInput, { slug: c.req.param("slug") });
  return c.json(await listWorkstreams(ctxOf(c), input));
});

/** Body `{ name }`. */
adminApi.post("/projects/:slug/workstreams", async (c) => {
  const input = parse(CreateWorkstreamInput, { ...(await readJson(c)), slug: c.req.param("slug") });
  return c.json(await createWorkstream(ctxOf(c), input), 201);
});

/** Body `{ name?, archived? }`. */
adminApi.patch("/projects/:slug/workstreams/:workstream", async (c) => {
  const input = parse(UpdateWorkstreamInput, {
    ...(await readJson(c)),
    slug: c.req.param("slug"),
    workstream: c.req.param("workstream"),
  });
  return c.json(await updateWorkstream(ctxOf(c), input));
});

// ---------------------------------------------------------------- organization

adminApi.get("/org", async (c) => c.json(await getOrgSettings(ctxOf(c))));

adminApi.patch("/org", async (c) => {
  const input = parse(UpdateOrgInput, await readJson(c));
  return c.json(await updateOrg(ctxOf(c), input));
});
