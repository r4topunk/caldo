/**
 * Agent members end to end (spec "Agent members"): an org admin creates an agent and issues its
 * token through Administração; that token drives /mcp as the agent, and every write is recorded under
 * the agent's handle with its client label.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CheckInOutput, CreateCardOutput, LogUpdateOutput } from "@/contracts";
import { cardEvent, checkIn, user } from "@/db/schema";
import type { AuthEnv } from "@/server/auth";
import { createAgent, createAgentToken } from "@/services/admin";
import { createWorld, type World } from "@/services/testing";
import { mcp } from "./index";

const URL_MCP = "http://localhost:3000/mcp";

let w: World;
let app: Hono<AuthEnv>;
const clients: Client[] = [];

beforeEach(async () => {
  w = await createWorld();
  app = new Hono<AuthEnv>();
  app.use("*", async (c, next) => {
    c.set("db", w.db);
    await next();
  });
  app.route("/mcp", mcp);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

async function connect(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: async (url, init) => app.request(String(url), init),
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "caldo-test", version: "0.0.0" });
  await client.connect(transport);
  clients.push(client);
  return client;
}

describe("agent member over MCP", () => {
  it("admin creates agent → issues token → the token acts as the agent and events carry it as actor", async () => {
    const admin = w.ctx(w.users.admin, "web");
    await createAgent(admin, { handle: "revisor", display_name: "Revisor de PR", projects: ["solar"] });
    const { secret } = await createAgentToken(admin, { handle: "revisor", name: "mac mini" });
    const [agent] = await w.db.select().from(user).where(eq(user.handle, "revisor"));

    const client = await connect(secret);
    const checkedIn = await client.callTool({ name: "check_in", arguments: {} });
    expect(checkedIn.isError).toBeFalsy();
    expect(CheckInOutput.parse(checkedIn.structuredContent).me).toEqual({
      handle: "revisor",
      display_name: "Revisor de PR",
    });
    expect(await w.db.select().from(checkIn).where(eq(checkIn.userId, agent.id))).toHaveLength(1);

    const created = await client.callTool({
      name: "create_card",
      arguments: { project: "solar", title: "Revisar PR 12", status: "todo" },
    });
    expect(created.isError).toBeFalsy();
    const card = CreateCardOutput.parse(created.structuredContent);
    expect(card).toMatchObject({ owner: "revisor", created_via: "revisor" });

    const logged = await client.callTool({
      name: "log_update",
      arguments: { ref: card.ref, text: "Revisão feita, dois comentários" },
    });
    expect(LogUpdateOutput.parse(logged.structuredContent)).toMatchObject({
      type: "update",
      actor: "revisor",
      client: "revisor",
    });
    const events = await w.db
      .select()
      .from(cardEvent)
      .where(and(eq(cardEvent.actorId, agent.id), eq(cardEvent.type, "update")));
    expect(events).toHaveLength(1);
    expect(events[0].client).toBe("revisor");

    const mine = await client.callTool({ name: "search_cards", arguments: { owner: "me" } });
    expect(mine.isError).toBeFalsy();
    expect((mine.structuredContent as { cards: { ref: string }[] }).cards.map((c) => c.ref)).toEqual([card.ref]);
  });
});
