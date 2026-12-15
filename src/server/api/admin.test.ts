/** /api/v1/admin in-process on PGlite: session only, happy paths, domain errors. */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminPersonSchema,
  AdminProjectSchema,
  CaldoErrorSchema,
  CreateTokenOutput,
  ListTokensOutput,
  TokenSchema,
  ListAdminProjectsOutput,
  ListPeopleOutput,
  ListWorkstreamsOutput,
  OrgSettingsSchema,
  ProjectMembersOutput,
} from "@/contracts";
import type { AuthEnv } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/auth/config";
import { createSession, signSessionId } from "@/services/sessions";
import { createWorld, type World } from "@/services/testing";
import { createToken } from "@/services/tokens";
import { api } from "./index";

const SECRET = "test-only-session-secret";
const ORIGIN = "http://localhost:3000";

let world: World;
let app: Hono<AuthEnv>;

function makeApp(w: World) {
  const a = new Hono<AuthEnv>();
  a.use(async (c, next) => {
    c.set("db", w.db);
    await next();
  });
  a.route("/api/v1", api);
  return a;
}

async function cookieFor(userId: string) {
  const s = await createSession({ db: world.db }, { userId, organizationId: world.orgId });
  return { cookie: `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}`, origin: ORIGIN };
}

function send(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const headers: Record<string, string> = { ...init.headers };
  let body: string | undefined;
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  return app.request(`/api/v1/admin${path}`, { method: init.method ?? "GET", headers, body });
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(CaldoErrorSchema.parse(await res.json()).code).toBe(code);
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_URL", ORIGIN);
  world = await createWorld();
  app = makeApp(world);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/v1/admin", () => {
  it("needs a session: no credential and a bearer token are both 401", async () => {
    expect((await send("/people")).status).toBe(401);
    const { secret } = await createToken(world.ctx(world.users.admin), { name: "t", client_label: "claude-code" });
    expect((await send("/people", { headers: { authorization: `Bearer ${secret}` } })).status).toBe(401);
  });

  it("workstreams: a lead lists, creates and archives; a member is forbidden", async () => {
    const lead = await cookieFor(world.users.lead);
    const created = await send("/projects/solar/workstreams", { method: "POST", headers: lead, body: { name: "Portal" } });
    expect(created.status).toBe(201);
    expect(ListWorkstreamsOutput.parse(await created.json()).workstreams.map((x) => x.slug)).toEqual(["portal"]);
    const archived = await send("/projects/solar/workstreams/portal", {
      method: "PATCH",
      headers: lead,
      body: { archived: true },
    });
    expect(ListWorkstreamsOutput.parse(await archived.json()).workstreams[0].archived).toBe(true);
    const member = await cookieFor(world.users.member);
    await expectError(await send("/projects/solar/workstreams", { headers: member }), 403, "forbidden");
  });

  it("people: list, add, set role, remove", async () => {
    const h = await cookieFor(world.users.admin);
    ListPeopleOutput.parse(await (await send("/people", { headers: h })).json());

    const added = await send("/people", { method: "POST", headers: h, body: { handle: "@xvito", projects: ["solar"] } });
    expect(added.status).toBe(201);
    expect(AdminPersonSchema.parse(await added.json()).person.handle).toBe("xvito");

    const role = await send("/people/xvito", { method: "PATCH", headers: h, body: { role: "admin" } });
    expect(AdminPersonSchema.parse(await role.json()).role).toBe("admin");

    const removed = await send("/people/xvito", { method: "DELETE", headers: h });
    expect(await removed.json()).toEqual({ handle: "xvito", removed: true });
  });

  it("projects: create, update, members", async () => {
    const h = await cookieFor(world.users.admin);
    const created = await send("/projects", { method: "POST", headers: h, body: { slug: "birch", name: "BIRCH" } });
    expect(created.status).toBe(201);
    expect(AdminProjectSchema.parse(await created.json()).slug).toBe("BIRCH");

    const patched = await send("/projects/BIRCH", { method: "PATCH", headers: h, body: { archived: true } });
    expect(AdminProjectSchema.parse(await patched.json()).archived).toBe(true);

    const put = await send("/projects/solar/members/outsider", { method: "PUT", headers: h, body: { role: "viewer" } });
    expect(ProjectMembersOutput.parse(await put.json()).members.some((m) => m.person.handle === "outsider")).toBe(true);

    const del = await send("/projects/solar/members/outsider", { method: "DELETE", headers: h });
    expect(del.status).toBe(200);

    ListAdminProjectsOutput.parse(await (await send("/projects", { headers: h })).json());
  });

  it("org: read and update; a bad timezone is invalid_value", async () => {
    const h = await cookieFor(world.users.admin);
    OrgSettingsSchema.parse(await (await send("/org", { headers: h })).json());
    const ok = await send("/org", { method: "PATCH", headers: h, body: { stale_days: 4 } });
    expect(OrgSettingsSchema.parse(await ok.json()).stale_days).toBe(4);
    await expectError(await send("/org", { method: "PATCH", headers: h, body: { timezone: "Nope/Nope" } }), 400, "invalid_value");
    await expectError(await send("/org", { method: "PATCH", headers: h, body: { stale_days: 40 } }), 400, "invalid_value");
  });

  it("a lead manages their project's members but nothing else", async () => {
    const h = await cookieFor(world.users.lead);
    const list = ListAdminProjectsOutput.parse(await (await send("/projects", { headers: h })).json());
    expect(list.projects.map((p) => p.slug)).toEqual(["solar"]);
    const put = await send("/projects/solar/members/outsider", { method: "PUT", headers: h, body: { role: "member" } });
    expect(put.status).toBe(200);
    await expectError(await send("/people", { headers: h }), 404, "not_found");
    await expectError(await send("/org", { headers: h }), 404, "not_found");
  });

  it("a member gets not_found", async () => {
    const h = await cookieFor(world.users.member);
    await expectError(await send("/projects", { headers: h }), 404, "not_found");
  });

  it("agent members: an admin creates one, issues, lists and revokes its tokens, and removes it", async () => {
    const admin = await cookieFor(world.users.admin);
    const created = await send("/agents", {
      method: "POST",
      headers: admin,
      body: { handle: "@revisor", display_name: "Revisor", projects: ["solar"] },
    });
    expect(created.status).toBe(201);
    expect(AdminPersonSchema.parse(await created.json()).person).toMatchObject({ handle: "revisor", is_agent: true });

    const issued = await send("/agents/revisor/tokens", { method: "POST", headers: admin, body: { name: "mac mini" } });
    expect(issued.status).toBe(201);
    const { token, secret } = CreateTokenOutput.parse(await issued.json());
    expect(token.client_label).toBe("revisor");

    // The agent's own token never reaches /admin (session only), and it has no session.
    expect((await send("/people", { headers: { authorization: `Bearer ${secret}` } })).status).toBe(401);

    const listed = await send("/agents/revisor/tokens", { headers: admin });
    expect(ListTokensOutput.parse(await listed.json()).tokens.map((t) => t.id)).toEqual([token.id]);

    const revoked = await send(`/agents/revisor/tokens/${token.id}`, { method: "DELETE", headers: admin });
    expect(revoked.status).toBe(200);
    expect(TokenSchema.parse(await revoked.json()).revoked_at).not.toBeNull();

    expect((await send("/people/revisor", { method: "DELETE", headers: admin })).status).toBe(200);
  });

  it("agent members: a non-admin gets not_found on every agent path, a token gets 401", async () => {
    const admin = await cookieFor(world.users.admin);
    await send("/agents", { method: "POST", headers: admin, body: { handle: "revisor", display_name: "Revisor" } });
    const issued = CreateTokenOutput.parse(
      await (await send("/agents/revisor/tokens", { method: "POST", headers: admin, body: { name: "x" } })).json(),
    );
    const paths: { path: string; method: string; body?: unknown }[] = [
      { path: "/agents", method: "POST", body: { handle: "bot", display_name: "Bot" } },
      { path: "/agents/revisor/tokens", method: "GET" },
      { path: "/agents/revisor/tokens", method: "POST", body: { name: "x" } },
      { path: `/agents/revisor/tokens/${issued.token.id}`, method: "DELETE" },
    ];
    const { secret } = await createToken(world.ctx(world.users.member), { name: "t", client_label: "claude-code" });
    for (const who of [world.users.member, world.users.lead]) {
      const headers = await cookieFor(who);
      for (const p of paths) await expectError(await send(p.path, { ...p, headers }), 404, "not_found");
    }
    for (const p of paths) {
      expect((await send(p.path, { ...p, headers: { authorization: `Bearer ${secret}` } })).status).toBe(401);
    }
  });
});
