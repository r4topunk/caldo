/**
 * REST routes, mounted at /api/v1 by app.ts. They mirror the MCP tools for the UI and scripts:
 * parse input with the shared Zod contracts, call the same services, format output.
 * Every route except /health needs a session cookie or a bearer token.
 */
import { Hono, type Context } from "hono";
import {
  ActivityQuery,
  CheckOutInput,
  CreateCardInput,
  CreateTokenInput,
  FeedQuery,
  GetCardInput,
  LogUpdateInput,
  ObjectivePageInput,
  ProjectFeedQuery,
  RevokeTokenInput,
  SearchCardsInput,
  SetStatusInput,
  UpdateCardInput,
} from "@/contracts";
import { getRequestDb, requireActor, requireSession, type AuthEnv } from "@/server/auth";
import { createCard, getCard, searchCards, setStatus, updateCard } from "@/services/cards";
import { getAttention } from "@/services/attention";
import { checkIn, checkOut } from "@/services/checkin";
import type { Ctx } from "@/services/context";
import { logUpdate } from "@/services/events";
import { getActivity } from "@/services/activity";
import { getFeed } from "@/services/feed";
import { getFeedByProject } from "@/services/project-feed";
import { getObjectivePage } from "@/services/objectives";
import { createToken, listTokens, revokeToken } from "@/services/tokens";
import { onApiError, parse, readJson } from "./errors";
import { buildOpenApiDocument } from "./openapi";
import { projectPageApi } from "./project-page";
import { personDayApi } from "./person-day";
import { adminApi } from "./admin";

type ApiContext = Context<AuthEnv>;

function ctxOf(c: ApiContext): Ctx {
  return { db: getRequestDb(c), actor: c.get("actor") };
}

/** Query string as an object; `limit` is turned into a number so the shared contract can check it. */
function queryOf(c: ApiContext): Record<string, unknown> {
  const query: Record<string, unknown> = { ...c.req.query() };
  if (typeof query.limit === "string" && query.limit.trim() !== "" && !Number.isNaN(Number(query.limit))) {
    query.limit = Number(query.limit);
  }
  return query;
}

export const api = new Hono<AuthEnv>();

api.onError(onApiError);

api.get("/health", (c) => c.json({ ok: true, service: "caldo" }));

// Public, like /health: describes the read-only routes, holds no data.
api.get("/openapi.json", (c) => c.json(buildOpenApiDocument()));

// Personal tokens are managed from the web only: a leaked token must not be able to mint more.
api.use("/me/tokens", requireSession);
api.use("/me/tokens/*", requireSession);
api.use("/cards", requireActor);
api.use("/cards/*", requireActor);
api.use("/objectives/*", requireActor);
api.use("/feed", requireActor);
api.use("/feed/*", requireActor);
api.use("/me/attention", requireActor);
api.use("/me/check-in", requireActor);
api.use("/me/check-out", requireActor);

// ---------------------------------------------------------------- cards

api.get("/cards", async (c) => {
  const input = parse(SearchCardsInput, queryOf(c));
  return c.json(await searchCards(ctxOf(c), input));
});

api.post("/cards", async (c) => {
  const input = parse(CreateCardInput, await readJson(c));
  return c.json(await createCard(ctxOf(c), input), 201);
});

api.get("/cards/:ref", async (c) => {
  const input = parse(GetCardInput, { ref: c.req.param("ref") });
  return c.json(await getCard(ctxOf(c), input));
});

api.patch("/cards/:ref", async (c) => {
  const input = parse(UpdateCardInput, { ...(await readJson(c)), ref: c.req.param("ref") });
  return c.json(await updateCard(ctxOf(c), input));
});

api.post("/cards/:ref/events", async (c) => {
  const input = parse(LogUpdateInput, { ...(await readJson(c)), ref: c.req.param("ref") });
  return c.json(await logUpdate(ctxOf(c), input), 201);
});

api.post("/cards/:ref/status", async (c) => {
  const input = parse(SetStatusInput, { ...(await readJson(c)), ref: c.req.param("ref") });
  return c.json(await setStatus(ctxOf(c), input));
});

// ---------------------------------------------------------------- objectives (read-only; writes go through the agent)

api.get("/objectives/:ref", async (c) => {
  const input = parse(ObjectivePageInput, { ref: c.req.param("ref") });
  return c.json(await getObjectivePage(ctxOf(c), input));
});

// ---------------------------------------------------------------- feed

api.get("/feed", async (c) => {
  const input = parse(FeedQuery, c.req.query());
  return c.json(await getFeed(ctxOf(c), input));
});

/** Repeated (`?project=a&project=b`) or comma-separated (`?project=a,b`) list parameter. */
function listOf(c: ApiContext, name: string): string[] | undefined {
  const values = (c.req.queries(name) ?? []).flatMap((v) => v.split(",")).map((v) => v.trim());
  const list = values.filter((v) => v !== "");
  return list.length > 0 ? list : undefined;
}

/** Feed by project and card: `?period=day|week&date=YYYY-MM-DD&project=…&person=…&timezone=…`. */
api.get("/feed/projects", async (c) => {
  const input = parse(ProjectFeedQuery, {
    period: c.req.query("period"),
    date: c.req.query("date"),
    projects: listOf(c, "project"),
    people: listOf(c, "person"),
    timezone: c.req.query("timezone"),
  });
  return c.json(await getFeedByProject(ctxOf(c), input));
});

/**
 * Activity timeline: `?period=today|7d|30d&view=…&q=…&project=…&ws=…&person=…&type=…&status=…&cursor=…&limit=…`.
 * List parameters repeat or take commas.
 */
api.get("/feed/activity", async (c) => {
  const input = parse(ActivityQuery, {
    period: c.req.query("period"),
    view: c.req.query("view"),
    q: c.req.query("q"),
    projects: listOf(c, "project"),
    workstreams: listOf(c, "ws"),
    people: listOf(c, "person"),
    types: listOf(c, "type"),
    statuses: listOf(c, "status"),
    cursor: c.req.query("cursor"),
    limit: queryOf(c).limit,
  });
  return c.json(await getActivity(ctxOf(c), input));
});

// ---------------------------------------------------------------- attention

// GET: unlike check-in it records nothing.
api.get("/me/attention", async (c) => c.json(await getAttention(ctxOf(c))));

// ---------------------------------------------------------------- check-in / check-out

// POST: it records a check_in row and moves the cursor, so it must not be reachable by navigation.
api.post("/me/check-in", async (c) => c.json(await checkIn(ctxOf(c))));

api.post("/me/check-out", async (c) => {
  const input = parse(CheckOutInput, await readJson(c));
  return c.json(await checkOut(ctxOf(c), input));
});

// ---------------------------------------------------------------- tokens

api.get("/me/tokens", async (c) => c.json(await listTokens(ctxOf(c))));

api.post("/me/tokens", async (c) => {
  const input = parse(CreateTokenInput, await readJson(c));
  return c.json(await createToken(ctxOf(c), input), 201);
});

api.delete("/me/tokens/:id", async (c) => {
  const input = parse(RevokeTokenInput, { id: c.req.param("id") });
  return c.json({ token: await revokeToken(ctxOf(c), input) });
});

/** Same as DELETE /me/tokens/:id, with the id in a JSON body `{ id }`. */
api.delete("/me/tokens", async (c) => {
  const input = parse(RevokeTokenInput, await readJson(c));
  return c.json({ token: await revokeToken(ctxOf(c), input) });
});

// ---------------------------------------------------------------- projects (Projeto page)

api.route("/projects", projectPageApi);

// ---------------------------------------------------------------- Meu dia and Time

api.route("/", personDayApi);

// ---------------------------------------------------------------- Administração

api.route("/admin", adminApi);
