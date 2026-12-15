/**
 * The OpenAPI document matches the app: every GET route is documented or deliberately excluded,
 * every documented path exists, and each documented response schema accepts the real response.
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthEnv } from "@/server/auth";
import { createWorld, type World } from "@/services/testing";
import { createObjective } from "@/services/objectives";
import { createToken } from "@/services/tokens";
import { api } from "./index";
import { buildOpenApiDocument, DOCUMENTED_ROUTES, openApiPath, UNDOCUMENTED_GET_ROUTES } from "./openapi";

let world: World;
let app: Hono<AuthEnv>;
let auth: Record<string, string>;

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
  const { secret } = await createToken(world.ctx(world.users.member), { name: "portal", client_label: "portal" });
  auth = { authorization: `Bearer ${secret}` };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function get(path: string, headers: Record<string, string> = auth) {
  return app.request(`/api/v1${path}`, { headers });
}

describe("GET /openapi.json", () => {
  it("is public and returns the document", async () => {
    const res = await get("/openapi.json", {});
    expect(res.status).toBe(200);
    const doc = await res.json();
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths)).toEqual(DOCUMENTED_ROUTES.map((r) => openApiPath(r.path)));
  });

  it("documents every GET route except the excluded ones, and nothing that does not exist", () => {
    const getRoutes = new Set(
      api.routes.filter((r) => r.method === "GET").map((r) => r.path.replace(/^\/api\/v1/, "")),
    );
    const excluded = (path: string) =>
      UNDOCUMENTED_GET_ROUTES.some((p) => (p.endsWith("/*") ? path.startsWith(p.slice(0, -1)) : path === p));
    const documented = new Set(DOCUMENTED_ROUTES.map((r) => r.path));

    expect([...getRoutes].filter((p) => !excluded(p) && !documented.has(p))).toEqual([]);
    expect([...documented].filter((p) => !getRoutes.has(p))).toEqual([]);
  });

  it("has no dangling component refs", () => {
    const doc = buildOpenApiDocument();
    const text = JSON.stringify(doc);
    const refs = [...text.matchAll(/"\$ref":"#\/components\/(schemas|responses)\/([^"]+)"/g)];
    expect(refs.length).toBeGreaterThan(0);
    for (const [, kind, name] of refs) {
      expect((doc.components as Record<string, Record<string, unknown>>)[kind!]![name!]).toBeDefined();
    }
    expect(text).not.toContain('"#/$defs');
  });

  it("marks path parameters required and documents list parameters", () => {
    const doc = buildOpenApiDocument();
    const card = doc.paths["/cards/{ref}"] as { get: { parameters: { name: string; in: string; required: boolean }[] } };
    expect(card.get.parameters).toEqual([expect.objectContaining({ name: "ref", in: "path", required: true })]);
    const feed = doc.paths["/feed/projects"] as { get: { parameters: { name: string; style?: string }[] } };
    expect(feed.get.parameters.find((p) => p.name === "project")?.style).toBe("form");
  });
});

describe("documented responses match the real ones", () => {
  async function seedCard() {
    const res = await app.request("/api/v1/cards", {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ project: "solar", title: "Publicar post do lançamento", status: "doing", done_when: "Post no ar" }),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { ref: string }).ref;
  }

  function routeFor(path: string) {
    const route = DOCUMENTED_ROUTES.find((r) => r.path === path);
    if (!route) throw new Error(`not documented: ${path}`);
    return route;
  }

  it.each([
    ["/health", "/health"],
    ["/cards", "/cards?project=solar"],
    ["/cards/:ref", "/cards/{ref}"],
    ["/feed", "/feed?limit=5"],
    ["/feed/projects", "/feed/projects?period=week&project=solar"],
    ["/feed/activity", "/feed/activity?period=30d&project=solar&type=created,update&q=post"],
    ["/me/attention", "/me/attention"],
    ["/me/day", "/me/day"],
    ["/people", "/people"],
    ["/people/:handle/day", "/people/lead/day"],
    ["/projects/:slug", "/projects/solar"],
    ["/projects/:slug", "/projects/solar?tab=done&weeks=2"],
    ["/projects/:slug", "/projects/solar?tab=activity&period=day"],
    ["/projects/:slug", "/projects/solar?tab=people"],
    ["/projects/:slug", "/projects/solar?objective=none"],
    ["/projects/:slug/objectives", "/projects/solar/objectives"],
    ["/projects/:slug/objectives", "/projects/solar/objectives?status=closed"],
  ])("%s (%s)", async (path, url) => {
    const ref = await seedCard();
    const res = await get(url.replace("{ref}", ref));
    expect(res.status).toBe(200);
    const parsed = routeFor(path).response.safeParse(await res.json());
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it("/objectives/:ref and /projects/:slug/objectives with an objective and a linked card", async () => {
    const ctx = world.ctx(world.users.member);
    await createObjective(ctx, { project: "solar", title: "Infra fora do cartão", measure: "Zero cobranças", owner: "member" });
    const ref = await seedCard();
    const linked = await app.request(`/api/v1/cards/${ref}`, {
      method: "PATCH",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ objective: "SOLAR-O1" }),
    });
    expect(linked.status).toBe(200);
    for (const [path, url] of [
      ["/objectives/:ref", "/objectives/solar-o1"],
      ["/projects/:slug/objectives", "/projects/solar/objectives"],
      ["/projects/:slug", "/projects/solar?objective=O1"],
      ["/cards/:ref", `/cards/${ref}`],
    ] as const) {
      const res = await get(url);
      expect(res.status, url).toBe(200);
      const parsed = routeFor(path).response.safeParse(await res.json());
      expect(parsed.error?.issues ?? []).toEqual([]);
    }
    expect((await get("/objectives/SOLAR-O9")).status).toBe(404);
  });
});
