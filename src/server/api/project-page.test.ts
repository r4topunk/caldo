/** GET /api/v1/projects/:slug in-process on PGlite: tabs, validation, 401 and not_found. */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaldoErrorSchema, ListProjectsOutput, ProjectMembershipOutput, ProjectPageResponse } from "@/contracts";
import type { AuthEnv } from "@/server/auth";
import { createCard } from "@/services/cards";
import { createWorld, type World } from "@/services/testing";
import { createToken } from "@/services/tokens";
import { api } from "./index";

let world: World;
let app: Hono<AuthEnv>;

async function bearerFor(userId: string) {
  const { secret } = await createToken(world.ctx(userId), { name: "test", client_label: "claude-code" });
  return { authorization: `Bearer ${secret}` };
}

const get = (path: string, headers: Record<string, string> = {}) =>
  app.request(`/api/v1${path}`, { method: "GET", headers });

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(CaldoErrorSchema.parse(await res.json()).code).toBe(code);
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "test-only-session-secret");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  world = await createWorld();
  app = new Hono<AuthEnv>();
  app.use(async (c, next) => {
    c.set("db", world.db);
    await next();
  });
  app.route("/api/v1", api);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /projects/:slug", () => {
  it("needs credentials", async () => {
    await expectError(await get("/projects/solar"), 401, "forbidden");
  });

  it("returns each tab, the slug matched case-insensitively", async () => {
    const auth = await bearerFor(world.users.member);
    await createCard(world.ctx(world.users.member), { project: "solar", title: "Aberto", status: "todo" });

    const open = await get("/projects/SOLAR", auth);
    expect(open.status).toBe(200);
    const body = ProjectPageResponse.parse(await open.json());
    expect(body).toMatchObject({ tab: "open", open_count: 1, project: { slug: "solar" } });

    for (const tab of ["done", "activity", "people"] as const) {
      const res = await get(`/projects/solar?tab=${tab}&weeks=2&period=day`, auth);
      expect(res.status).toBe(200);
      expect(ProjectPageResponse.parse(await res.json()).tab).toBe(tab);
    }
  });

  it("rejects bad input and hides projects the actor cannot read", async () => {
    const auth = await bearerFor(world.users.member);
    await expectError(await get("/projects/solar?tab=board", auth), 400, "invalid_value");
    await expectError(await get("/projects/solar?tab=done&weeks=0", auth), 400, "invalid_value");
    await expectError(await get("/projects/solar?tab=done&weeks=abc", auth), 400, "invalid_value");
    await expectError(await get("/projects/grove", auth), 404, "not_found");
    await expectError(await get("/projects/nope", auth), 404, "not_found");
  });
});

describe("project directory", () => {
  const send = (method: string, path: string, headers: Record<string, string>) =>
    app.request(`/api/v1${path}`, { method, headers });

  it("needs credentials", async () => {
    await expectError(await get("/projects"), 401, "forbidden");
    await expectError(await send("POST", "/projects/grove/membership", {}), 401, "forbidden");
  });

  it("lists, joins and leaves", async () => {
    const auth = await bearerFor(world.users.member);
    const listed = ListProjectsOutput.parse(await (await get("/projects", auth)).json());
    expect(listed.projects.map((p) => [p.slug, p.role])).toEqual([
      ["solar", "member"],
      ["grove", null],
    ]);

    const joined = await send("POST", "/projects/grove/membership", auth);
    expect(joined.status).toBe(200);
    expect(ProjectMembershipOutput.parse(await joined.json()).project.role).toBe("member");
    expect((await get("/projects/grove", auth)).status).toBe(200);

    const left = await send("DELETE", "/projects/grove/membership", auth);
    expect(ProjectMembershipOutput.parse(await left.json()).project.role).toBeNull();
    await expectError(await get("/projects/grove", auth), 404, "not_found");
    await expectError(await send("POST", "/projects/nada/membership", auth), 404, "not_found");
  });
});
