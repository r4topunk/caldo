import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { user } from "@/db/schema";
import {
  CheckInOutput,
  CheckOutOutput,
  CreateCardOutput,
  CreateObjectiveOutput,
  ListProjectsOutput,
  LogUpdateOutput,
  ProjectMembershipOutput,
  ReviewObjectivesOutput,
  UpdateObjectiveOutput,
  SetStatusOutput,
} from "@/contracts";
import { CaldoErrorSchema } from "@/contracts/common";
import type { AuthEnv } from "@/server/auth";
import { createWorld, type World } from "@/services/testing";
import { createToken, revokeToken } from "@/services/tokens";
import { AGENT_RULES, CONFIRMATION_FORMAT, ERROR_HANDLING, ROUTINE, mcp } from "./index";
import { SERVER_INSTRUCTIONS } from "./instructions";
import { TOOLS_BY_NAME } from "./tools";

const URL_MCP = "http://localhost:3000/mcp";

let w: World;
let app: Hono<AuthEnv>;
let secret: string;
let tokenId: string;
const clients: Client[] = [];

beforeEach(async () => {
  w = await createWorld();
  app = new Hono<AuthEnv>();
  app.use("*", async (c, next) => {
    c.set("db", w.db);
    await next();
  });
  app.route("/mcp", mcp);
  const created = await createToken(
    { db: w.db, actor: { userId: w.users.member, organizationId: w.orgId, client: "web" } },
    { name: "laptop", client_label: "claude-code" },
  );
  secret = created.secret;
  tokenId = created.token.id;
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

async function connect(token: string | null = secret): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: async (url, init) => app.request(String(url), init),
    requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  });
  const client = new Client({ name: "caldo-test", version: "0.0.0" });
  await client.connect(transport);
  clients.push(client);
  return client;
}

type ToolResult = Awaited<ReturnType<Client["callTool"]>>;

function textOf(result: ToolResult): string {
  const [first] = result.content as { type: string; text: string }[];
  expect(first.type).toBe("text");
  return first.text;
}

function errorBody(result: ToolResult) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  return CaldoErrorSchema.parse(JSON.parse(textOf(result)));
}

describe("MCP /mcp", () => {
  it("tells the agent to suggest mentions in the five cases", async () => {
    const client = await connect();
    const text = client.getInstructions() ?? "";
    const line = text.split("\n").find((l) => l.startsWith("- Suggest mentions")) ?? "";
    expect(line).toContain("in the same batch");
    expect(line).toContain("the person decides");
    expect(line).toContain("(1) a card goes to waiting because of a person");
    expect(line).toContain("(2) a card is created for another person, or its owner changes");
    expect(line).toContain("(3) a card another person requested is done or discarded: mention the requester");
    expect(line).toContain("(4) the definition, done_when or title of another person's card changes");
    expect(line).toContain('(5) a card is moved to another project');
    expect(line).toContain('"Moved to X-NN"');
    expect(text).not.toContain("mention only who the person named");
  });

  it("sends the thirteen agent rules as server instructions", async () => {
    const client = await connect();
    expect(client.getServerVersion()?.name).toBe("caldo");
    const instructions = client.getInstructions() ?? "";
    expect(AGENT_RULES).toHaveLength(13);
    for (const rule of AGENT_RULES) expect(instructions).toContain(rule);
    // The routine, confirmation format and error handling replace the old client-side skill.
    expect(instructions).toContain(ROUTINE);
    expect(instructions).toContain(CONFIRMATION_FORMAT);
    expect(instructions).toContain(ERROR_HANDLING);
  });

  it("keeps one card per piece of work: reuse, reassign, absorb, cite", () => {
    expect(AGENT_RULES[0]).toContain("when a card for the same work exists, use it");
    expect(ROUTINE).toContain("Never discard and recreate a card to change its owner");
    expect(ROUTINE).toContain('reason: "Absorbed by X-NN"');
    expect(ROUTINE).toContain("Cite the specific card that is the point, not a bigger one around it.");
  });

  it("asks for the status and definition of new cards and explains handles", () => {
    expect(CONFIRMATION_FORMAT).toContain(`A new card's block also shows "Status:"`);
    expect(CONFIRMATION_FORMAT).toContain('"Definition:"');
    expect(CONFIRMATION_FORMAT).toContain("Never write a field value the person did not see.");
    expect(CONFIRMATION_FORMAT).toContain("status, done_when and definition");
    expect(ROUTINE).toContain('search_cards {owner: "me", status: "inbox"}');
    expect(ROUTINE).toContain("create_card without status lands in inbox");
    expect(ROUTINE).toContain("if yesterday_open is true, first offer to close the last worked day (ask which day if unsure");
    expect(ROUTINE).not.toContain("day review");
    expect(SERVER_INSTRUCTIONS).toContain('search_cards owner "me" is the person you act for; for writes');
    expect(ERROR_HANDLING).toContain("never silently drop someone the person named");
  });

  it("says how many cards a truncated search left out", () => {
    const search = TOOLS_BY_NAME.get("search_cards")!;
    const row = { ref: "SOLAR-1", title: "Revisar", status: "inbox" as const, owner: "member", co_owners: [], updated_at: "2026-11-10T13:00:00.000Z" };
    expect(search.summarize({ cards: [row], total: 12 })).toContain("1 of 12 card(s):");
    expect(search.summarize({ cards: [{ ...row, co_owners: ["lead", "other"] }], total: 1 })).toContain(
      '- SOLAR-1 "Revisar" [inbox] owner member +lead,other',
    );
    expect(search.summarize({ cards: [row], total: 1 })).toContain("1 card(s):");
  });

  it("lists exactly the eight v0 tools, the three objective tools and the three project tools with input and output schemas", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "check_in",
        "check_out",
        "create_card",
        "create_objective",
        "get_card",
        "join_project",
        "leave_project",
        "list_projects",
        "log_update",
        "review_objectives",
        "search_cards",
        "set_status",
        "update_card",
        "update_objective",
      ].sort(),
    );
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
    }
    const create = tools.find((t) => t.name === "create_card")!;
    expect(create.inputSchema.required).toEqual(expect.arrayContaining(["project", "title"]));
  });

  it("gives every tool a title and explicit behavior annotations (A5)", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const reads = new Set(["search_cards", "get_card", "review_objectives", "list_projects"]);
    const overwrites = new Set(["set_status", "update_card", "update_objective", "leave_project"]);
    for (const t of tools) {
      expect(t.title, t.name).toBeTruthy();
      expect(t.annotations, t.name).toMatchObject({
        readOnlyHint: reads.has(t.name),
        destructiveHint: overwrites.has(t.name),
        idempotentHint: expect.any(Boolean),
        openWorldHint: false,
      });
    }
  });

  it("runs check_in → create_card → log_update → set_status(done) → check_out", async () => {
    const client = await connect();

    const checkIn = await client.callTool({ name: "check_in", arguments: {} });
    expect(checkIn.isError).toBeFalsy();
    const lists = CheckInOutput.parse(checkIn.structuredContent);
    expect(lists.since).toBeNull();
    expect(textOf(checkIn)).toContain("Check-in");

    const search = await client.callTool({
      name: "search_cards",
      arguments: { query: "landing page" },
    });
    expect(search.structuredContent).toEqual({ cards: [], total: 0 });

    const created = await client.callTool({
      name: "create_card",
      arguments: {
        project: "solar",
        title: "Publicar landing page",
        status: "doing",
        done_when: "Landing no ar no domínio final",
      },
    });
    expect(created.isError).toBeFalsy();
    const card = CreateCardOutput.parse(created.structuredContent);
    expect(card).toMatchObject({
      ref: "SOLAR-1",
      status: "doing",
      owner: "member",
      created_via: "claude-code",
    });
    expect(textOf(created)).toContain("SOLAR-1");

    const logged = await client.callTool({
      name: "log_update",
      arguments: { ref: card.ref, text: "Deploy feito", link: "https://example.com/pr/1" },
    });
    const event = LogUpdateOutput.parse(logged.structuredContent);
    expect(event).toMatchObject({ type: "update", client: "claude-code", actor: "member" });

    const done = await client.callTool({
      name: "set_status",
      arguments: {
        ref: card.ref,
        status: "done",
        evidence: "https://example.com/pr/1",
        size: "medium",
      },
    });
    expect(done.isError).toBeFalsy();
    expect(SetStatusOutput.parse(done.structuredContent)).toMatchObject({
      status: "done",
      size: "medium",
    });

    const got = await client.callTool({ name: "get_card", arguments: { ref: "solar-1" } });
    expect((got.structuredContent as { events: unknown[] }).events.length).toBe(3);

    const out = await client.callTool({ name: "check_out", arguments: {} });
    expect(out.isError).toBeFalsy();
    const summary = CheckOutOutput.parse(out.structuredContent);
    expect(summary.done_by_size).toEqual({ small: 0, medium: 1, large: 0 });
    expect(summary.projects).toHaveLength(1);
    expect(summary.projects[0].project).toBe("solar");
    expect(summary.projects[0].cards[0].events.map((e) => e.type)).toEqual([
      "created",
      "update",
      "done",
    ]);
    expect(textOf(out)).toContain("medium 1");
  });

  it("carries the objective rules, routine and confirmation lines", () => {
    expect(AGENT_RULES[10]).toContain("the title is a result, not an activity, and the measure is verifiable");
    expect(AGENT_RULES[10]).toContain("propose a card instead");
    expect(AGENT_RULES[10]).toContain("at most 5 active objectives per project and warn when one owner would have more than 3");
    expect(AGENT_RULES[11]).toContain('Ask "which objective does this advance?" only when the project has active objectives');
    expect(AGENT_RULES[11]).toContain('"none" is a valid answer');
    expect(AGENT_RULES[11]).toContain("Never link a card to an objective without asking");
    expect(AGENT_RULES[12]).toContain("cites the ref of each card");
    expect(AGENT_RULES[12]).toContain("never claims progress that is not in an event");
    expect(AGENT_RULES[12]).toContain("the objective's owner gives the verdict");
    expect(CONFIRMATION_FORMAT).toContain('Workstream: portal\nObjective: SOLAR-O1 "Infra off Lia\'s personal card"\nCard: SOLAR-42');
    expect(CONFIRMATION_FORMAT).toContain("project, workstream, objective, card");
    expect(ROUTINE).toContain("review_objectives {project, from?, to?} (read-only)");
    expect(ROUTINE).toContain("at the last-Monday meeting, run review_objectives and propose the closes");
    expect(ROUTINE).not.toContain("done_without_objective");
  });

  it("runs create_objective → create_card/update_card with objective → review_objectives → close", async () => {
    const client = await connect();
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).toBeFalsy();
      return result;
    };

    const created = await call("create_objective", {
      project: "solar",
      title: "Infra fora do cartão da Lia",
      measure: "Nenhuma cobrança da SOLAR no cartão da Lia",
      owner: "member",
    });
    expect(CreateObjectiveOutput.parse(created.structuredContent)).toMatchObject({
      ref: "SOLAR-O1",
      // default period: the current month, whichever month the suite runs in
      period_start: expect.stringMatching(/^\d{4}-\d{2}-01$/),
      period_end: expect.stringMatching(/^\d{4}-\d{2}-(28|29|30|31)$/),
      created_via: "claude-code",
    });
    expect(textOf(created)).toContain('SOLAR-O1 "Infra fora do cartão da Lia" [active]');

    const search = await call("search_cards", { project: "solar" });
    expect((search.structuredContent as { objectives: { ref: string }[] }).objectives.map((o) => o.ref)).toEqual([
      "SOLAR-O1",
    ]);
    expect(textOf(search)).toContain("Active objectives of the project: SOLAR-O1");

    const done = await call("create_card", {
      project: "solar",
      title: "Trocar cartão do Pinata",
      status: "done",
      evidence: "https://example.com/pinata",
      size: "small",
      objective: "SOLAR-O1",
    });
    expect(CreateCardOutput.parse(done.structuredContent).objective).toBe("SOLAR-O1");
    const open = await call("create_card", { project: "solar", title: "Trocar Namecheap", status: "todo" });
    const ref = CreateCardOutput.parse(open.structuredContent).ref;
    await call("update_card", { ref, objective: "SOLAR-O1" });
    const loose = await call("create_card", {
      project: "solar",
      title: "Post do release",
      status: "done",
      evidence: "Post no ar",
      size: "medium",
    });

    const got = await call("get_card", { ref });
    expect((got.structuredContent as { objective: { ref: string } }).objective.ref).toBe("SOLAR-O1");

    const bad = await client.callTool({ name: "update_card", arguments: { ref, objective: "SOLAR-O7" } });
    expect(errorBody(bad)).toMatchObject({ code: "invalid_value" });
    // A value that is not ref-shaped reaches the service and gets the list of active objectives.
    const loosely = await client.callTool({ name: "update_card", arguments: { ref, objective: "infra do cartão" } });
    expect(errorBody(loosely)).toMatchObject({ code: "invalid_value" });
    expect(textOf(loosely)).toContain("Active objectives of SOLAR: SOLAR-O1");

    const review = await call("review_objectives", { project: "solar" });
    const r = ReviewObjectivesOutput.parse(review.structuredContent);
    expect(r.objectives[0]).toMatchObject({ ref: "SOLAR-O1", counts: { done: 1, open: 1, waiting: 0, stale: 0 } });
    expect(r.without_objective.cards.map((c) => c.ref)).toEqual([CreateCardOutput.parse(loose.structuredContent).ref]);
    const text = textOf(review);
    expect(text).toContain("SOLAR-O1");
    expect(text).toContain("1 done (SOLAR-1)");
    expect(text).toContain(`1 open (${ref})`);
    expect(text).toContain("Without objective: 1 done card(s) (SOLAR-3).");

    const missing = await client.callTool({ name: "update_objective", arguments: { ref: "SOLAR-O1", close: {} } });
    expect(errorBody(missing)).toMatchObject({ code: "missing_fields", missing: ["close.outcome", "close.note"] });

    const closed = await call("update_objective", {
      ref: "SOLAR-O1",
      close: { outcome: "partial", note: `Falta ${ref}.` },
    });
    expect(UpdateObjectiveOutput.parse(closed.structuredContent)).toMatchObject({ status: "closed", outcome: "partial" });
    expect(textOf(closed)).toContain("Closed solar / SOLAR-O1");

    const reopen = await client.callTool({ name: "update_objective", arguments: { ref: "SOLAR-O1", title: "De novo" } });
    expect(errorBody(reopen)).toMatchObject({ code: "invalid_value" });
    const after = await call("search_cards", { project: "solar" });
    expect(textOf(after)).toContain("The project has no active objectives.");
  });

  it("lists projects, joins an open one and leaves it", async () => {
    const client = await connect();
    const listed = await client.callTool({ name: "list_projects", arguments: {} });
    expect(listed.isError).toBeFalsy();
    expect(
      ListProjectsOutput.parse(listed.structuredContent).projects.map((p) => [p.slug, p.role, p.can_join]),
    ).toEqual([
      ["solar", "member", false],
      ["grove", null, true],
    ]);
    expect(textOf(listed)).toContain("grove \"Grove\": you can join");

    const joined = await client.callTool({ name: "join_project", arguments: { project: "grove" } });
    expect(ProjectMembershipOutput.parse(joined.structuredContent).project.role).toBe("member");
    const left = await client.callTool({ name: "leave_project", arguments: { project: "grove" } });
    expect(ProjectMembershipOutput.parse(left.structuredContent).project.role).toBeNull();

    const missing = await client.callTool({ name: "join_project", arguments: { project: "nada" } });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain("not_found");
  });

  it("returns the spec error shape for missing required fields", async () => {
    const client = await connect();
    await client.callTool({
      name: "create_card",
      arguments: { project: "solar", title: "Revisar contrato" },
    });
    const result = await client.callTool({
      name: "set_status",
      arguments: { ref: "SOLAR-1", status: "waiting" },
    });
    expect(errorBody(result)).toEqual({
      code: "missing_fields",
      message: expect.stringContaining("waiting"),
      missing: expect.arrayContaining(["waiting_for", "recheck_on"]),
    });
  });

  it("returns the spec error shape for input that fails the contract", async () => {
    const client = await connect();
    const missing = await client.callTool({ name: "create_card", arguments: { title: "Sem projeto" } });
    expect(errorBody(missing)).toEqual({
      code: "missing_fields",
      message: expect.any(String),
      missing: ["project"],
    });

    const invalid = await client.callTool({
      name: "set_status",
      arguments: { ref: "SOLAR-1", status: "paused" },
    });
    expect(errorBody(invalid).code).toBe("invalid_value");
  });

  it("takes a display name with spaces and accents as owner, and lists people for an unknown one", async () => {
    await w.db.update(user).set({ displayName: "Zimá Rodrigues" }).where(eq(user.id, w.users.other));
    const client = await connect();
    const created = await client.callTool({
      name: "create_card",
      arguments: { project: "solar", title: "Editar vídeo", owner: "Zima Rodrigues" },
    });
    expect(created.isError).toBeFalsy();
    expect(CreateCardOutput.parse(created.structuredContent).owner).toBe("other");

    const unknown = await client.callTool({
      name: "create_card",
      arguments: { project: "solar", title: "Editar vídeo", owner: "Fulano de Tal" },
    });
    const body = errorBody(unknown);
    expect(body.code).toBe("invalid_value");
    expect(body.message).toContain("Person not found in owner: Fulano de Tal.");
    expect(body.message).toContain("Valid people:");
  });

  it("returns not_found as a tool error", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "get_card", arguments: { ref: "SOLAR-999" } });
    expect(errorBody(result).code).toBe("not_found");
  });

  it("lists and renders the checkin and checkout prompts", async () => {
    const client = await connect();
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual(["checkin", "checkout"]);

    const checkin = await client.getPrompt({ name: "checkin" });
    const text = (checkin.messages[0].content as { text: string }).text;
    expect(text).toContain("check_in");
    expect(text).toContain(AGENT_RULES[1]);
    expect(text).toContain(CONFIRMATION_FORMAT);

    const checkout = await client.getPrompt({ name: "checkout", arguments: { day: "2026-11-09" } });
    expect((checkout.messages[0].content as { text: string }).text).toContain(
      "check_out tool with day 2026-11-09",
    );
  });

  it("rejects requests without a valid personal token", async () => {
    await expect(connect(null)).rejects.toThrow();

    const res = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
    expect(CaldoErrorSchema.parse(await res.json()).code).toBe("forbidden");

    const bad = await app.request("/mcp", {
      method: "POST",
      headers: { authorization: "Bearer caldo_pat_nope", "content-type": "application/json" },
      body: "{}",
    });
    expect(bad.status).toBe(401);

    await revokeToken(
      { db: w.db, actor: { userId: w.users.member, organizationId: w.orgId, client: "web" } },
      { id: tokenId },
    );
    await expect(connect()).rejects.toThrow();
  });

  it("answers GET with 405 (stateless, no SSE stream)", async () => {
    const res = await app.request("/mcp", { headers: { authorization: `Bearer ${secret}` } });
    expect(res.status).toBe(405);
  });
});
