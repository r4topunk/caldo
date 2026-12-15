/**
 * `GET /api/v1/projects/:slug?tab=open|done|activity|people|objectives&weeks=N&period=day|week&workstream=…&objective=…`: the Projeto
 * screen's data (docs/ui/ds/app-v3.html, A3), the same service the page calls. Mounted by
 * api/index.ts at /projects.
 *
 * Project directory (CALDO-48): `GET /api/v1/projects` lists the projects the person can see,
 * `POST /api/v1/projects/:slug/membership` joins an open project, `DELETE` the same path leaves it.
 */
import { Hono } from "hono";
import { JoinProjectInput, LeaveProjectInput, ProjectObjectivesQuery, ProjectPageQuery } from "@/contracts";
import { getRequestDb, requireActor, type AuthEnv } from "@/server/auth";
import { getProjectPage } from "@/services/project-page";
import { listProjectObjectives } from "@/services/objectives";
import { joinProject, leaveProject, listProjects } from "@/services/projects";
import { onApiError, parse } from "./errors";

/** A numeric query value as a number so the contract can check it; anything else passes through. */
function numberOr(value: string | undefined): unknown {
  return value !== undefined && value.trim() !== "" && !Number.isNaN(Number(value)) ? Number(value) : value;
}

export const projectPageApi = new Hono<AuthEnv>();

projectPageApi.onError(onApiError);

projectPageApi.get("/", requireActor, async (c) =>
  c.json(await listProjects({ db: getRequestDb(c), actor: c.get("actor") })),
);

projectPageApi.post("/:slug/membership", requireActor, async (c) => {
  const input = parse(JoinProjectInput, { project: c.req.param("slug") });
  return c.json(await joinProject({ db: getRequestDb(c), actor: c.get("actor") }, input));
});

projectPageApi.delete("/:slug/membership", requireActor, async (c) => {
  const input = parse(LeaveProjectInput, { project: c.req.param("slug") });
  return c.json(await leaveProject({ db: getRequestDb(c), actor: c.get("actor") }, input));
});

projectPageApi.get("/:slug", requireActor, async (c) => {
  const input = parse(ProjectPageQuery, {
    slug: c.req.param("slug"),
    tab: c.req.query("tab"),
    weeks: numberOr(c.req.query("weeks")),
    period: c.req.query("period"),
    workstream: c.req.query("workstream"),
    objective: c.req.query("objective"),
  });
  return c.json(await getProjectPage({ db: getRequestDb(c), actor: c.get("actor") }, input));
});

/** `GET /projects/:slug/objectives?status=active|closed`: the project's objectives with their linked cards. */
projectPageApi.get("/:slug/objectives", requireActor, async (c) => {
  const input = parse(ProjectObjectivesQuery, { slug: c.req.param("slug"), status: c.req.query("status") });
  return c.json(await listProjectObjectives({ db: getRequestDb(c), actor: c.get("actor") }, input));
});
