/**
 * End-to-end on PGlite through the single Hono app (all three mounts): seed → token →
 * the day over /mcp → the same events in GET /api/v1/feed with the same token.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CheckInOutput,
  CheckOutOutput,
  CreateCardOutput,
  FeedResponse,
  LogUpdateOutput,
  SetStatusOutput,
} from "@/contracts";
import { organization, user } from "@/db/schema";
import { type SeedConfig, seed } from "@/db/seed";

const SEED: SeedConfig = {
  organization: { slug: "solar", name: "Solar", timezone: "America/Sao_Paulo" },
  admin: { handle: "ralfdev", displayName: "ralf" },
  projects: [{ slug: "SOLAR", name: "Solar" }, { slug: "BIRCH", name: "Birch" }],
};
const SEED_ADMIN = SEED.admin;
import { createTestDb, type TestDb } from "@/db/testing";
import { todayIn } from "@/domain/size";
import type { AuthEnv } from "@/server/auth";
import { createToken } from "@/services/tokens";
import { app } from "./app";

const ORIGIN = "http://localhost:3000";

let db: TestDb;
let server: Hono<AuthEnv>;
let secret: string;
let today: string;
let client: Client;

type ToolResult = Awaited<ReturnType<Client["callTool"]>>;

async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
  return result;
}

beforeAll(async () => {
  db = await createTestDb();
  await seed(db, SEED);
  const [admin] = await db.select().from(user).where(eq(user.handle, SEED_ADMIN.handle));
  const [org] = await db.select().from(organization).where(eq(organization.id, admin.organizationId));
  today = todayIn(org.timezone, new Date());

  const created = await createToken(
    { db, actor: { userId: admin.id, organizationId: org.id, client: "web" } },
    { name: "laptop", client_label: "claude-code" },
  );
  secret = created.secret;

  // The production app, with the test database injected the way the auth layer expects.
  server = new Hono<AuthEnv>();
  server.use("*", async (c, next) => {
    c.set("db", db);
    await next();
  });
  server.route("/", app);

  const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
    fetch: async (url, init) => server.request(String(url), init),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  client = new Client({ name: "caldo-e2e", version: "0.0.0" });
  await client.connect(transport);
});

afterAll(async () => {
  await client?.close();
});

describe("end to end: seed → token → MCP day → REST feed", () => {
  it("records the day over /mcp and shows the same events in /api/v1/feed", async () => {
    const checkIn = CheckInOutput.parse((await call("check_in", {})).structuredContent);
    expect(checkIn.since).toBeNull();
    expect(checkIn.day).toBe(today);

    // Quick record: created already done.
    const quick = CreateCardOutput.parse(
      (
        await call("create_card", {
          project: "SOLAR",
          title: "Publicar post de lançamento",
          status: "done",
          evidence: "https://example.com/post/1",
          size: "small",
        })
      ).structuredContent,
    );
    expect(quick).toMatchObject({ status: "done", size: "small", owner: SEED_ADMIN.handle });

    const card = CreateCardOutput.parse(
      (
        await call("create_card", {
          project: "SOLAR",
          title: "Configurar domínio do Caldo",
          status: "doing",
          done_when: "Domínio responde com HTTPS",
        })
      ).structuredContent,
    );
    expect(card.status).toBe("doing");
    expect(card.ref).not.toBe(quick.ref);

    const update = LogUpdateOutput.parse(
      (await call("log_update", { ref: card.ref, text: "DNS apontado", link: "https://example.com/dns" }))
        .structuredContent,
    );
    expect(update).toMatchObject({ type: "update", client: "claude-code" });

    const waiting = SetStatusOutput.parse(
      (
        await call("set_status", {
          ref: card.ref,
          status: "waiting",
          waiting_for: "Propagação do DNS",
          recheck_on: today,
        })
      ).structuredContent,
    );
    expect(waiting).toMatchObject({ status: "waiting", recheck_on: today });

    const done = SetStatusOutput.parse(
      (
        await call("set_status", {
          ref: card.ref,
          status: "done",
          evidence: "https://example.com/dns-ok",
          size: "medium",
        })
      ).structuredContent,
    );
    expect(done).toMatchObject({ status: "done", waiting_for: null, recheck_on: null });

    const out = CheckOutOutput.parse((await call("check_out", {})).structuredContent);
    expect(out.day).toBe(today);
    expect(out.done_by_size).toEqual({ small: 1, medium: 1, large: 0 });
    expect(out.doing_without_event_today).toEqual([]);

    const expected = [
      { ref: card.ref, type: "done" }, // waiting → done is typed `done`; data keeps from/to
      { ref: card.ref, type: "waiting_opened" },
      { ref: card.ref, type: "update" },
      { ref: card.ref, type: "created" },
      { ref: quick.ref, type: "done" },
      { ref: quick.ref, type: "created" },
    ];

    const res = await server.request(`${ORIGIN}/api/v1/feed`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect(res.status).toBe(200);
    const feed = FeedResponse.parse(await res.json());
    expect(feed.events.map((e) => ({ ref: e.ref, type: e.type }))).toEqual(expected);
    for (const e of feed.events) {
      expect(e).toMatchObject({ actor: SEED_ADMIN.handle, client: "claude-code" });
    }
    expect(feed.events[0].data).toMatchObject({ from: "waiting", to: "done" });
    expect(feed.events.find((e) => e.type === "update")?.link).toBe("https://example.com/dns");
  });

  it("returns the identical error body over MCP and REST", async () => {
    const args = { project: "SOLAR", title: "Fechar contrato", status: "waiting" };

    const viaMcp = await client.callTool({ name: "create_card", arguments: args });
    expect(viaMcp.isError).toBe(true);
    const [text] = viaMcp.content as { type: string; text: string }[];
    const mcpBody = JSON.parse(text.text);

    const res = await server.request(`${ORIGIN}/api/v1/cards`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    expect(res.status).toBe(400);
    const restBody = await res.json();

    expect(mcpBody).toEqual(restBody);
    expect(restBody).toMatchObject({
      code: "missing_fields",
      missing: expect.arrayContaining(["waiting_for", "recheck_on"]),
    });
  });

  it("answers 401 on every mount without credentials, before opening a database", async () => {
    // `app` itself, with no injected db and no DATABASE_URL.
    expect((await app.request("/api/v1/feed")).status).toBe(401);
    expect((await app.request("/mcp", { method: "POST" })).status).toBe(401);
    expect((await app.request("/api/v1/health")).status).toBe(200);
    // /auth/github redirects to GitHub (needs GITHUB_CLIENT_ID), so only check it is mounted.
    expect((await app.request("/auth/unknown")).status).toBe(404);
  });
});
