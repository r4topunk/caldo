/** GET /api/v1/me/day, /people and /people/:handle/day in-process on PGlite. */
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaldoErrorSchema, PeopleResponse, PersonDayResponse } from "@/contracts";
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

describe("Meu dia and Time routes", () => {
  it("need credentials", async () => {
    await expectError(await get("/me/day"), 401, "forbidden");
    await expectError(await get("/people"), 401, "forbidden");
    await expectError(await get("/people/member/day"), 401, "forbidden");
  });

  it("GET /me/day returns the viewer's page and records no check-in", async () => {
    const auth = await bearerFor(world.users.member);
    await createCard(world.ctx(world.users.member), { project: "solar", title: "Fazendo", status: "doing", done_when: "x" });
    const res = await get("/me/day", auth);
    expect(res.status).toBe(200);
    const body = PersonDayResponse.parse(await res.json());
    expect(body).toMatchObject({ is_viewer: true, person: { handle: "member" } });
    expect(body.open.doing.map((c) => c.ref)).toEqual(["SOLAR-1"]);
    const rows = await world.db.execute(sql.raw("select count(*)::int as n from check_in"));
    expect((rows.rows[0] as { n: number }).n).toBe(0);
  });

  it("GET /people lists the people of shared projects", async () => {
    const res = await get("/people", await bearerFor(world.users.member));
    expect(res.status).toBe(200);
    const body = PeopleResponse.parse(await res.json());
    expect(body.people.map((p) => p.person.handle)).toEqual(["member", "lead", "other", "viewer"]);
  });

  it("GET /people/:handle/day gives a shared person's page and hides everyone else", async () => {
    const auth = await bearerFor(world.users.member);
    const res = await get("/people/lead/day", auth);
    expect(res.status).toBe(200);
    expect(PersonDayResponse.parse(await res.json())).toMatchObject({ is_viewer: false, check: null });
    await expectError(await get("/people/groveonly/day", auth), 404, "not_found");
    await expectError(await get("/people/ninguem/day", auth), 404, "not_found");
    await expectError(await get("/people/@@/day", auth), 400, "invalid_value");
  });
});
