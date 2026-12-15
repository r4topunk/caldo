import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, session, user } from "@/db/schema";
import { LOCALE_COOKIE } from "@/i18n/locale";
import { createTestDb, type TestDb } from "@/db/testing";
import type { Ctx } from "@/services/context";
import { createSession, signSessionId } from "@/services/sessions";
import { createToken, revokeToken } from "@/services/tokens";
import { SESSION_COOKIE, STATE_COOKIE } from "./config";
import { GITHUB_TOKEN_URL, GITHUB_USER_URL, type FetchLike } from "./github";
import { requireActor, requireSession, type AuthEnv } from "./middleware";
import { createAuthRoutes } from "./routes";
import { seedOrgAndUser } from "./test-fixtures";

const SECRET = "test-only-session-secret";
const ORIGIN = "http://localhost:3000";

let db: TestDb;
let seeded: Awaited<ReturnType<typeof seedOrgAndUser>>;

function fakeGithub(profile: object, opts: { tokenBody?: object } = {}) {
  const calls: string[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push(url);
    if (url === GITHUB_TOKEN_URL) {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({ client_id: "test-client", code: "the-code" });
      return Response.json(opts.tokenBody ?? { access_token: "gho_test", token_type: "bearer" });
    }
    if (url === GITHUB_USER_URL) {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer gho_test");
      return Response.json(profile);
    }
    return new Response("unexpected", { status: 500 });
  };
  return { fn, calls };
}

function makeApp(fetchFn?: FetchLike) {
  const app = new Hono<AuthEnv>();
  app.use(async (c, next) => {
    c.set("db", db);
    await next();
  });
  app.route("/auth", createAuthRoutes({ fetch: fetchFn ?? (async () => new Response("no", { status: 500 })) }));
  app.get("/me", requireActor, (c) => c.json(c.get("actor")));
  app.post("/me", requireActor, (c) => c.json(c.get("actor")));
  app.get("/web-only", requireSession, (c) => c.json(c.get("actor")));
  return app;
}

function cookiesFrom(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const i = pair.indexOf("=");
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_URL", ORIGIN);
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-client-secret");
  db = await createTestDb();
  seeded = await seedOrgAndUser(db, { handle: "ralf" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function startLogin(app: Hono<AuthEnv>) {
  const res = await app.request("/auth/github");
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("location")!);
  const state = cookiesFrom(res)[STATE_COOKIE];
  return { res, location, state };
}

describe("GitHub OAuth", () => {
  it("GET /auth/github sets an httpOnly state cookie and redirects to GitHub", async () => {
    const { res, location, state } = await startLogin(makeApp());
    expect(location.origin + location.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe("test-client");
    expect(location.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/auth/github/callback`);
    expect(location.searchParams.get("state")).toBe(state);
    const line = res.headers.getSetCookie()[0];
    expect(line).toMatch(/HttpOnly/);
    expect(line).toMatch(/SameSite=Lax/);
  });

  it("callback happy path attaches the seeded user and sets a signed session cookie", async () => {
    const gh = fakeGithub({ id: 4242, login: "Ralf", name: "Renato", avatar_url: null });
    const app = makeApp(gh.fn);
    const { state } = await startLogin(app);

    const res = await app.request(`/auth/github/callback?code=the-code&state=${state}`, {
      headers: { cookie: `${STATE_COOKIE}=${state}` },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/feed");
    expect(gh.calls).toEqual([GITHUB_TOKEN_URL, GITHUB_USER_URL]);

    const sessionLine = res.headers.getSetCookie().find((l) => l.startsWith(`${SESSION_COOKIE}=`))!;
    expect(sessionLine).toMatch(/HttpOnly/);
    expect(sessionLine).toMatch(/SameSite=Lax/);
    expect(sessionLine).toMatch(/Max-Age=2592000/);
    expect(sessionLine).not.toMatch(/Secure/); // not production

    const [ident] = await db.select().from(identity).where(eq(identity.providerUserId, "4242"));
    expect(ident.userId).toBe(seeded.user.id);

    const cookie = cookiesFrom(res)[SESSION_COOKIE];
    const me = await app.request("/me", { headers: { cookie: `${SESSION_COOKIE}=${cookie}` } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ userId: seeded.user.id, organizationId: seeded.org.id, client: "web" });
  });

  it("callback mirrors the stored UI language in a cookie the browser can read", async () => {
    await db.update(user).set({ locale: "en" }).where(eq(user.id, seeded.user.id));
    const gh = fakeGithub({ id: 4243, login: "ralf", avatar_url: null });
    const app = makeApp(gh.fn);
    const { state } = await startLogin(app);
    const res = await app.request(`/auth/github/callback?code=the-code&state=${state}`, {
      headers: { cookie: `${STATE_COOKIE}=${state}` },
    });
    expect(res.status).toBe(302);
    const line = res.headers.getSetCookie().find((l) => l.startsWith(`${LOCALE_COOKIE}=`))!;
    expect(line).toMatch(/^caldo_locale=en;/);
    expect(line).not.toMatch(/HttpOnly/);
    expect(line).toMatch(/Path=\//);
  });

  it("sets Secure on the session cookie in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const app = makeApp(fakeGithub({ id: 1, login: "ralf" }).fn);
    const res = await app.request("/auth/github/callback?code=the-code&state=s1", {
      headers: { cookie: `${STATE_COOKIE}=s1` },
    });
    const sessionLine = res.headers.getSetCookie().find((l) => l.startsWith(`${SESSION_COOKIE}=`))!;
    expect(sessionLine).toMatch(/Secure/);
  });

  it("rejects a state that does not match the cookie, without calling GitHub", async () => {
    const gh = fakeGithub({ id: 1, login: "ralf" });
    const app = makeApp(gh.fn);
    for (const headers of [{ cookie: `${STATE_COOKIE}=expected` }, {} as Record<string, string>]) {
      const res = await app.request("/auth/github/callback?code=the-code&state=forged", { headers });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "invalid_value" });
    }
    expect(gh.calls).toEqual([]);
    expect(await db.select().from(session)).toEqual([]);
  });

  it("fails cleanly when GitHub rejects the code", async () => {
    const app = makeApp(fakeGithub({}, { tokenBody: { error: "bad_verification_code" } }).fn);
    const res = await app.request("/auth/github/callback?code=the-code&state=s1", {
      headers: { cookie: `${STATE_COOKIE}=s1` },
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ code: "invalid_value" });
  });

  it("POST /auth/logout revokes the session and requires same origin", async () => {
    const app = makeApp();
    const s = await createSession({ db }, { userId: seeded.user.id, organizationId: seeded.org.id });
    const cookie = `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}`;

    const cross = await app.request("/auth/logout", {
      method: "POST",
      headers: { cookie, origin: "https://evil.example" },
    });
    expect(cross.status).toBe(403);

    const res = await app.request("/auth/logout", { method: "POST", headers: { cookie, origin: ORIGIN } });
    expect(res.status).toBe(303);
    expect(cookiesFrom(res)[SESSION_COOKIE]).toBe("");
    const me = await app.request("/me", { headers: { cookie } });
    expect(me.status).toBe(401);
  });
});

describe("middleware", () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = { db, actor: { userId: seeded.user.id, organizationId: seeded.org.id, client: "web" } };
  });

  it("resolves a bearer token to an actor with the token's client_label", async () => {
    const { secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    const res = await makeApp().request("/me", { headers: { authorization: `Bearer ${secret}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      userId: seeded.user.id,
      organizationId: seeded.org.id,
      client: "claude-code",
    });
  });

  it("does not require Origin for token-authenticated writes", async () => {
    const { secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    const res = await makeApp().request("/me", { method: "POST", headers: { authorization: `Bearer ${secret}` } });
    expect(res.status).toBe(200);
  });

  it("answers 401 with the common error shape for missing, unknown, malformed or revoked tokens", async () => {
    const { token, secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    await revokeToken(ctx, { id: token.id });
    const app = makeApp();
    for (const headers of [
      {} as Record<string, string>,
      { authorization: `Bearer ${secret}` },
      { authorization: "Bearer caldo_pat_doesnotexist" },
      { authorization: "Basic abc" },
    ]) {
      const res = await app.request("/me", { headers });
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(["code", "message"]);
    }
  });

  it("a bad bearer does not fall back to a valid session cookie", async () => {
    const s = await createSession({ db }, { userId: seeded.user.id, organizationId: seeded.org.id });
    const res = await makeApp().request("/me", {
      headers: { cookie: `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}`, authorization: "Bearer caldo_pat_x" },
    });
    expect(res.status).toBe(401);
  });

  it("rejects tampered, revoked and expired session cookies", async () => {
    const app = makeApp();
    const s = await createSession({ db }, { userId: seeded.user.id, organizationId: seeded.org.id });
    const signed = signSessionId(s.id, SECRET);
    const tampered = signed.slice(0, -2) + (signed.endsWith("AA") ? "BB" : "AA");
    expect((await app.request("/me", { headers: { cookie: `${SESSION_COOKIE}=${tampered}` } })).status).toBe(401);

    const expired = await createSession(
      { db, now: new Date("2020-01-01T00:00:00Z") },
      { userId: seeded.user.id, organizationId: seeded.org.id },
    );
    const expiredCookie = `${SESSION_COOKIE}=${signSessionId(expired.id, SECRET)}`;
    expect((await app.request("/me", { headers: { cookie: expiredCookie } })).status).toBe(401);

    await db.update(session).set({ revokedAt: new Date() }).where(eq(session.id, s.id));
    expect((await app.request("/me", { headers: { cookie: `${SESSION_COOKIE}=${signed}` } })).status).toBe(401);
  });

  it("requires same origin for cookie-authenticated writes", async () => {
    const app = makeApp();
    const s = await createSession({ db }, { userId: seeded.user.id, organizationId: seeded.org.id });
    const cookie = `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}`;
    expect((await app.request("/me", { method: "POST", headers: { cookie } })).status).toBe(403);
    const cross = await app.request("/me", { method: "POST", headers: { cookie, origin: "https://evil.example" } });
    expect(cross.status).toBe(403);
    expect(await cross.json()).toMatchObject({ code: "forbidden" });
    const ok = await app.request("/me", { method: "POST", headers: { cookie, origin: ORIGIN } });
    expect(ok.status).toBe(200);
  });

  it("requireSession refuses bearer tokens", async () => {
    const { secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    const app = makeApp();
    expect((await app.request("/web-only", { headers: { authorization: `Bearer ${secret}` } })).status).toBe(401);
    const s = await createSession({ db }, { userId: seeded.user.id, organizationId: seeded.org.id });
    const res = await app.request("/web-only", {
      headers: { cookie: `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}` },
    });
    expect(res.status).toBe(200);
  });
});
