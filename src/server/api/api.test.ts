/**
 * /api/v1 handlers in-process on PGlite: happy path per route, validation errors, 401 without
 * credentials, and not_found for a project the actor does not belong to.
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AttentionResponse,
  CardSchema,
  CaldoErrorSchema,
  CheckInOutput,
  CheckOutOutput,
  CreateTokenOutput,
  EventSchema,
  FeedResponse,
  GetCardOutput,
  ListTokensOutput,
  ProjectFeedResponse,
  SearchCardsOutput,
  TokenSchema,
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
/** Bearer header of `member` (solar member, client claude-code). */
let memberAuth: Record<string, string>;

function makeApp(w: World) {
  const a = new Hono<AuthEnv>();
  a.use(async (c, next) => {
    c.set("db", w.db);
    await next();
  });
  a.route("/api/v1", api);
  return a;
}

async function bearerFor(userId: string, client = "claude-code") {
  const { secret } = await createToken(world.ctx(userId), { name: "test", client_label: client });
  return { authorization: `Bearer ${secret}` };
}

async function sessionCookieFor(userId: string) {
  const s = await createSession({ db: world.db }, { userId, organizationId: world.orgId });
  return `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}`;
}

function send(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const headers: Record<string, string> = { ...init.headers };
  let body: string | undefined;
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = typeof init.body === "string" ? init.body : JSON.stringify(init.body);
  }
  return app.request(`/api/v1${path}`, { method: init.method ?? "GET", headers, body });
}

async function createSolarCard(title = "Publicar post do lançamento") {
  const res = await send("/cards", { method: "POST", headers: memberAuth, body: { project: "solar", title } });
  expect(res.status).toBe(201);
  return CardSchema.parse(await res.json());
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = CaldoErrorSchema.parse(await res.json());
  expect(body.code).toBe(code);
  return body;
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_URL", ORIGIN);
  world = await createWorld();
  app = makeApp(world);
  memberAuth = await bearerFor(world.users.member);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("authentication", () => {
  it("GET /health needs no credentials", async () => {
    const res = await send("/health");
    expect(res.status).toBe(200);
  });

  it.each([
    ["GET", "/cards"],
    ["POST", "/cards"],
    ["GET", "/cards/SOLAR-1"],
    ["PATCH", "/cards/SOLAR-1"],
    ["POST", "/cards/SOLAR-1/events"],
    ["POST", "/cards/SOLAR-1/status"],
    ["GET", "/feed"],
    ["GET", "/feed/projects"],
    ["GET", "/me/attention"],
    ["POST", "/me/check-in"],
    ["POST", "/me/check-out"],
    ["GET", "/me/tokens"],
    ["POST", "/me/tokens"],
    ["DELETE", "/me/tokens/00000000-0000-4000-8000-000000000000"],
  ])("%s %s without credentials is 401", async (method, path) => {
    const res = await send(path, { method });
    expect(res.status).toBe(401);
    expect(CaldoErrorSchema.parse(await res.json()).code).toBe("forbidden");
  });

  it("records the token's client label on events", async () => {
    const created = await createSolarCard();
    expect(created.created_via).toBe("claude-code");
  });

  it("accepts the session cookie, with client web", async () => {
    const cookie = await sessionCookieFor(world.users.member);
    const res = await send("/cards", {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
      body: { project: "solar", title: "Revisar texto do site" },
    });
    expect(res.status).toBe(201);
    expect(CardSchema.parse(await res.json()).created_via).toBe("web");
  });
});

describe("GET /cards", () => {
  it("searches cards", async () => {
    await createSolarCard("Publicar post do lançamento");
    await createSolarCard("Revisar contrato");
    const res = await send("/cards?query=post&project=solar&limit=5", { headers: memberAuth });
    expect(res.status).toBe(200);
    const body = SearchCardsOutput.parse(await res.json());
    expect(body.cards.map((c) => c.title)).toEqual(["Publicar post do lançamento"]);
  });

  it("rejects an invalid limit and status", async () => {
    await expectError(await send("/cards?limit=50", { headers: memberAuth }), 400, "invalid_value");
    await expectError(await send("/cards?limit=abc", { headers: memberAuth }), 400, "invalid_value");
    await expectError(await send("/cards?status=late", { headers: memberAuth }), 400, "invalid_value");
  });

  it("is not_found for a project the actor is not in", async () => {
    await expectError(await send("/cards?project=grove", { headers: memberAuth }), 404, "not_found");
  });
});

describe("POST /cards", () => {
  it("creates a card", async () => {
    const card = await createSolarCard();
    expect(card).toMatchObject({ ref: "SOLAR-1", status: "inbox", owner: "member", requester: "member" });
  });

  it("returns missing_fields with every missing field", async () => {
    const res = await send("/cards", { method: "POST", headers: memberAuth, body: {} });
    const body = await expectError(res, 400, "missing_fields");
    expect(body.missing).toEqual(expect.arrayContaining(["project", "title"]));
  });

  it("returns the domain missing_fields for a quick record without evidence", async () => {
    const res = await send("/cards", {
      method: "POST",
      headers: memberAuth,
      body: { project: "solar", title: "Publicar post", status: "done" },
    });
    const body = await expectError(res, 400, "missing_fields");
    expect(body.missing).toEqual(expect.arrayContaining(["evidence", "size"]));
  });

  it("rejects malformed JSON", async () => {
    const res = await send("/cards", { method: "POST", headers: memberAuth, body: "{not json" });
    await expectError(res, 400, "invalid_value");
  });

  it("is not_found for a project the actor is not in", async () => {
    const res = await send("/cards", {
      method: "POST",
      headers: memberAuth,
      body: { project: "grove", title: "Criar card no grove" },
    });
    await expectError(res, 404, "not_found");
  });

  it("is forbidden for a viewer", async () => {
    const res = await send("/cards", {
      method: "POST",
      headers: await bearerFor(world.users.viewer),
      body: { project: "solar", title: "Criar card como viewer" },
    });
    await expectError(res, 403, "forbidden");
  });
});

describe("GET /cards/:ref", () => {
  it("returns the card with subtasks and events", async () => {
    await createSolarCard();
    const res = await send("/cards/solar-1", { headers: memberAuth });
    expect(res.status).toBe(200);
    const body = GetCardOutput.parse(await res.json());
    expect(body.card.ref).toBe("SOLAR-1");
    expect(body.events.map((e) => e.type)).toEqual(["created"]);
  });

  it("rejects a malformed ref", async () => {
    await expectError(await send("/cards/not-a-ref", { headers: memberAuth }), 400, "invalid_value");
  });

  it("is not_found for a card of a project the actor is not in", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1", { headers: await bearerFor(world.users.groveOnly) });
    await expectError(res, 404, "not_found");
  });
});

describe("PATCH /cards/:ref", () => {
  it("updates fields", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1", {
      method: "PATCH",
      headers: memberAuth,
      body: { title: "Publicar post revisado", due_on: "2026-11-20" },
    });
    expect(res.status).toBe(200);
    expect(CardSchema.parse(await res.json())).toMatchObject({
      title: "Publicar post revisado",
      due_on: "2026-11-20",
    });
  });

  it("rejects an invalid date", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1", { method: "PATCH", headers: memberAuth, body: { due_on: "amanhã" } });
    await expectError(res, 400, "invalid_value");
  });

  it("is not_found for a card of a project the actor is not in", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1", {
      method: "PATCH",
      headers: await bearerFor(world.users.groveOnly),
      body: { title: "Tentar editar" },
    });
    await expectError(res, 404, "not_found");
  });
});

describe("POST /cards/:ref/events", () => {
  it("logs an update", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1/events", {
      method: "POST",
      headers: memberAuth,
      body: { text: "Rascunho pronto", link: "https://example.com/pr/1" },
    });
    expect(res.status).toBe(201);
    expect(EventSchema.parse(await res.json())).toMatchObject({
      type: "update",
      body: "Rascunho pronto",
      client: "claude-code",
    });
  });

  it("requires text", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1/events", { method: "POST", headers: memberAuth, body: {} });
    expect((await expectError(res, 400, "missing_fields")).missing).toEqual(["text"]);
  });

  it("is not_found for a card of a project the actor is not in", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1/events", {
      method: "POST",
      headers: await bearerFor(world.users.groveOnly),
      body: { text: "Oi" },
    });
    await expectError(res, 404, "not_found");
  });
});

describe("POST /cards/:ref/status", () => {
  it("changes status", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1/status", {
      method: "POST",
      headers: memberAuth,
      body: { status: "doing", done_when: "Post publicado no blog" },
    });
    expect(res.status).toBe(200);
    expect(CardSchema.parse(await res.json())).toMatchObject({ status: "doing" });
  });

  it("returns the spec's missing_fields body", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1/status", {
      method: "POST",
      headers: memberAuth,
      body: { status: "waiting", waiting_for: "Aprovação do cliente" },
    });
    const body = await expectError(res, 400, "missing_fields");
    expect(body).toEqual({
      code: "missing_fields",
      message: "To move to waiting, missing: recheck_on",
      missing: ["recheck_on"],
    });
  });

  it("is not_found for a card of a project the actor is not in", async () => {
    await createSolarCard();
    const res = await send("/cards/SOLAR-1/status", {
      method: "POST",
      headers: await bearerFor(world.users.groveOnly),
      body: { status: "todo" },
    });
    await expectError(res, 404, "not_found");
  });
});

describe("GET /feed/projects", () => {
  it("returns cards grouped by project, with list filters from repeated or comma-separated params", async () => {
    await createSolarCard("Primeiro card do feed");
    await createSolarCard("Segundo card do feed");
    const res = await send("/feed/projects?period=week&project=solar&person=member,other", {
      headers: memberAuth,
    });
    expect(res.status).toBe(200);
    const body = ProjectFeedResponse.parse(await res.json());
    expect(body.period).toBe("week");
    expect(body.from <= body.to).toBe(true);
    expect(body.projects.map((p) => p.slug)).toEqual(["solar"]);
    expect(body.projects[0].cards.map((c) => c.title)).toEqual([
      "Segundo card do feed",
      "Primeiro card do feed",
    ]);

    const cookie = await sessionCookieFor(world.users.member);
    const web = await send("/feed/projects?person=member&person=other", { headers: { cookie } });
    expect(ProjectFeedResponse.parse(await web.json()).projects).toHaveLength(1);
  });

  it("rejects bad input and hides projects the actor cannot read", async () => {
    await expectError(await send("/feed/projects?period=month", { headers: memberAuth }), 400, "invalid_value");
    await expectError(await send("/feed/projects?date=2026-13-01", { headers: memberAuth }), 400, "invalid_value");
    await expectError(await send("/feed/projects?project=grove", { headers: memberAuth }), 404, "not_found");
  });
});

describe("GET /me/attention", () => {
  it("returns the queue without recording a check-in", async () => {
    const res = await send("/me/attention", { headers: memberAuth });
    expect(res.status).toBe(200);
    expect(AttentionResponse.parse(await res.json()).items).toEqual([]);
    const checkIn = await send("/me/check-in", { method: "POST", headers: memberAuth });
    expect(CheckInOutput.parse(await checkIn.json()).since).toBeNull();
  });
});

describe("GET /feed", () => {
  it("lists events newest first with a cursor", async () => {
    await createSolarCard("Primeiro card do feed");
    await createSolarCard("Segundo card do feed");
    const res = await send("/feed?project=solar&person=member&limit=1", { headers: memberAuth });
    expect(res.status).toBe(200);
    const page1 = FeedResponse.parse(await res.json());
    expect(page1.events.map((e) => e.card_title)).toEqual(["Segundo card do feed"]);
    expect(page1.next_cursor).not.toBeNull();

    const res2 = await send(`/feed?limit=1&cursor=${page1.next_cursor}`, { headers: memberAuth });
    const page2 = FeedResponse.parse(await res2.json());
    expect(page2.events.map((e) => e.card_title)).toEqual(["Primeiro card do feed"]);
  });

  it("rejects an invalid cursor and limit", async () => {
    await expectError(await send("/feed?cursor=nope", { headers: memberAuth }), 400, "invalid_value");
    await expectError(await send("/feed?limit=0", { headers: memberAuth }), 400, "invalid_value");
  });

  it("is not_found for a project the actor is not in", async () => {
    await expectError(await send("/feed?project=grove", { headers: memberAuth }), 404, "not_found");
  });
});

describe("check-in and check-out", () => {
  it("POST /me/check-in returns the sections", async () => {
    const res = await send("/me/check-in", { method: "POST", headers: memberAuth });
    expect(res.status).toBe(200);
    CheckInOutput.parse(await res.json());
  });

  it("POST /me/check-out summarizes the day, with or without a body", async () => {
    await createSolarCard();
    const res = await send("/me/check-out", { method: "POST", headers: memberAuth });
    expect(res.status).toBe(200);
    CheckOutOutput.parse(await res.json());

    const withDay = await send("/me/check-out", { method: "POST", headers: memberAuth, body: { day: "2026-11-10" } });
    expect(withDay.status).toBe(200);
  });

  it("POST /me/check-out rejects an invalid day", async () => {
    const res = await send("/me/check-out", { method: "POST", headers: memberAuth, body: { day: "ontem" } });
    await expectError(res, 400, "invalid_value");
  });
});

describe("/me/tokens", () => {
  it("creates, lists and revokes a token through the session", async () => {
    const cookie = await sessionCookieFor(world.users.member);
    const write = { cookie, origin: ORIGIN };

    const created = await send("/me/tokens", {
      method: "POST",
      headers: write,
      body: { name: "Notebook", client_label: "claude-code" },
    });
    expect(created.status).toBe(201);
    const { token, secret } = CreateTokenOutput.parse(await created.json());

    const list = await send("/me/tokens", { headers: { cookie } });
    const listed = ListTokensOutput.parse(await list.json());
    expect(listed.tokens.map((t) => t.id)).toContain(token.id);
    expect(JSON.stringify(listed)).not.toContain(secret);

    const revoked = await send(`/me/tokens/${token.id}`, { method: "DELETE", headers: write });
    expect(revoked.status).toBe(200);
    const body = (await revoked.json()) as { token: unknown };
    expect(TokenSchema.parse(body.token).revoked_at).not.toBeNull();

    // The revoked token no longer authenticates.
    const denied = await send("/cards", { headers: { authorization: `Bearer ${secret}` } });
    expect(denied.status).toBe(401);
  });

  it("revokes with the id in the body", async () => {
    const cookie = await sessionCookieFor(world.users.member);
    const { token } = await createToken(world.ctx(world.users.member), { name: "x", client_label: "codex" });
    const res = await send("/me/tokens", { method: "DELETE", headers: { cookie, origin: ORIGIN }, body: { id: token.id } });
    expect(res.status).toBe(200);
  });

  it("requires client_label and name", async () => {
    const cookie = await sessionCookieFor(world.users.member);
    const res = await send("/me/tokens", { method: "POST", headers: { cookie, origin: ORIGIN }, body: { name: "Notebook" } });
    expect((await expectError(res, 400, "missing_fields")).missing).toEqual(["client_label"]);
    const noName = await send("/me/tokens", { method: "POST", headers: { cookie, origin: ORIGIN }, body: {} });
    expect((await expectError(noName, 400, "missing_fields")).missing).toContain("name");
  });

  it("rejects an invalid id and someone else's token", async () => {
    const cookie = await sessionCookieFor(world.users.member);
    const headers = { cookie, origin: ORIGIN };
    await expectError(await send("/me/tokens/abc", { method: "DELETE", headers }), 400, "invalid_value");
    const other = await createToken(world.ctx(world.users.other), { name: "y", client_label: "codex" });
    await expectError(await send(`/me/tokens/${other.token.id}`, { method: "DELETE", headers }), 404, "not_found");
  });

  it("is web-only: a bearer token cannot manage tokens", async () => {
    expect((await send("/me/tokens", { headers: memberAuth })).status).toBe(401);
  });

  it("refuses cross-origin cookie writes", async () => {
    const cookie = await sessionCookieFor(world.users.member);
    const res = await send("/me/tokens", {
      method: "POST",
      headers: { cookie, origin: "https://evil.example" },
      body: { name: "x", client_label: "codex" },
    });
    expect(res.status).toBe(403);
  });
});
