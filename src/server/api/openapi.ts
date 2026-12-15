/**
 * OpenAPI 3.1 document for the read-only part of /api/v1, generated from the same Zod contracts the
 * routes parse with, so it cannot drift from them. Served at `GET /api/v1/openapi.json`.
 *
 * Scope: the GET routes other platforms (the SOLAR portal) consume with a personal token. Writes,
 * `/me/tokens` and `/admin/*` (session only) stay out; `openapi.test.ts` fails when a GET route is
 * neither documented nor listed in `UNDOCUMENTED_GET_ROUTES`.
 */
import { z } from "zod";
import * as contracts from "@/contracts";
import {
  ActivityQuery,
  ActivityResponse,
  AttentionResponse,
  CaldoErrorSchema,
  FeedQuery,
  FeedResponse,
  GetCardInput,
  GetCardOutput,
  ObjectivePageInput,
  ObjectivePageResponse,
  ProjectObjectivesQuery,
  ProjectObjectivesResponse,
  PeopleResponse,
  PersonDayInput,
  PersonDayResponse,
  ProjectFeedQuery,
  ProjectFeedResponse,
  ProjectPageQuery,
  ListProjectsOutput,
  ProjectPageResponse,
  SearchCardsInput,
  SearchCardsOutput,
} from "@/contracts";

type AnyObject = z.ZodObject<z.ZodRawShape>;

export type DocumentedRoute = {
  /** Hono path syntax (`/cards/:ref`), relative to /api/v1. */
  path: string;
  tag: "Cards" | "Feed" | "People" | "Projects" | "Meta";
  summary: string;
  description: string;
  pathParams?: AnyObject;
  query?: AnyObject;
  /** Names of query parameters that repeat (`?project=a&project=b`) or take commas (`?project=a,b`). */
  listParams?: string[];
  response: z.ZodType;
  /** Component name of the 200 body; routes sharing a response schema share the name. */
  responseName: string;
  /** Public route: no bearer token. */
  public?: boolean;
};

const HealthResponse = z.object({ ok: z.literal(true), service: z.literal("caldo") });

/** The HTTP query of `/feed/projects`: singular, repeatable names mapped onto `ProjectFeedQuery`. */
const ProjectFeedHttpQuery = z.object({
  period: ProjectFeedQuery.shape.period,
  date: ProjectFeedQuery.shape.date,
  project: ProjectFeedQuery.shape.projects,
  person: ProjectFeedQuery.shape.people,
  timezone: ProjectFeedQuery.shape.timezone,
});

/** The HTTP query of `/feed/activity`: singular, repeatable names mapped onto `ActivityQuery`. */
const ActivityHttpQuery = z.object({
  period: ActivityQuery.shape.period,
  view: ActivityQuery.shape.view,
  q: ActivityQuery.shape.q,
  project: ActivityQuery.shape.projects,
  ws: ActivityQuery.shape.workstreams,
  person: ActivityQuery.shape.people,
  type: ActivityQuery.shape.types,
  status: ActivityQuery.shape.statuses,
  cursor: ActivityQuery.shape.cursor,
  limit: ActivityQuery.shape.limit,
});

export const DOCUMENTED_ROUTES: DocumentedRoute[] = [
  {
    path: "/health",
    tag: "Meta",
    summary: "Health check",
    description: "Answers without credentials.",
    response: HealthResponse,
    responseName: "Health",
    public: true,
  },
  {
    path: "/cards",
    tag: "Cards",
    summary: "Search cards",
    description:
      "Cards the token's person can read, matching every filter given, most recently updated first. At most 10 per call. With `project`, the answer also lists the project's active workstreams.",
    query: SearchCardsInput,
    response: SearchCardsOutput,
    responseName: "SearchCards",
  },
  {
    path: "/cards/:ref",
    tag: "Cards",
    summary: "Get a card",
    description: "The card, its subtasks and its last 30 events (newest first). A card the person cannot read is `not_found`.",
    pathParams: GetCardInput,
    response: GetCardOutput,
    responseName: "GetCard",
  },
  {
    path: "/feed",
    tag: "Feed",
    summary: "Event feed",
    description:
      "Events of every card the person can read, newest first, paginated with an opaque cursor: pass `next_cursor` as `cursor` until it is null.",
    query: FeedQuery,
    response: FeedResponse,
    responseName: "Feed",
  },
  {
    path: "/feed/projects",
    tag: "Feed",
    summary: "Feed by project",
    description:
      "For a day or a week, the cards that had events, grouped by project (latest event first), with counts by outcome, the one fact to show per card, link chips and the period's events. Days are local days in `timezone` (the organization's by default, America/Sao_Paulo). Filtering by a project the person cannot read is `not_found`.",
    query: ProjectFeedHttpQuery,
    listParams: ["project", "person"],
    response: ProjectFeedResponse,
    responseName: "ProjectFeed",
  },
  {
    path: "/feed/activity",
    tag: "Feed",
    summary: "Activity timeline",
    description:
      "Events of the period (today, 7d or 30d, ending today in the organization timezone) newest first, with search, filters and ready-made views, paginated with an opaque cursor. `facets` counts each option with every other active filter applied (not its own); `totals` gives every event of the period and the matching ones. Unknown or unreadable projects, workstreams and people are dropped, and `filters` echoes what was applied.",
    query: ActivityHttpQuery,
    listParams: ["project", "ws", "person", "type", "status"],
    response: ActivityResponse,
    responseName: "Activity",
  },
  {
    path: "/me/attention",
    tag: "People",
    summary: "Attention queue",
    description:
      "The person's queue without recording a check-in: overdue waits, cards asked of them still in inbox/todo with no event by them, then stale doing cards.",
    response: AttentionResponse,
    responseName: "Attention",
  },
  {
    path: "/me/day",
    tag: "People",
    summary: "My day",
    description: "The token's person: attention, open cards by status, what they recorded today, what they follow. Records nothing.",
    response: PersonDayResponse,
    responseName: "PersonDay",
  },
  {
    path: "/people",
    tag: "People",
    summary: "List people",
    description:
      "One row per person the token's person shares a readable project with: up to two doing titles, doing and waiting counts, shared projects. No done counts.",
    response: PeopleResponse,
    responseName: "People",
  },
  {
    path: "/people/:handle/day",
    tag: "People",
    summary: "A person's day",
    description:
      "Same shape as `/me/day` for another person. `not_found` unless they share a non-archived project the token's person can read.",
    pathParams: PersonDayInput,
    response: PersonDayResponse,
    responseName: "PersonDay",
  },
  {
    path: "/projects",
    tag: "Projects",
    summary: "Project directory",
    description:
      "The organization's projects the person can see: the ones they belong to (with their role), then the open ones they can join (`can_join`). Private projects show only to their members and org admins; personal and archived projects are left out. Join with `POST /projects/{slug}/membership`, leave with `DELETE` on the same path.",
    response: ListProjectsOutput,
    responseName: "ProjectDirectory",
  },
  {
    path: "/projects/:slug",
    tag: "Projects",
    summary: "Project page",
    description:
      "One tab of a project: `open` (open cards grouped by status), `done` (closed cards by week), `activity` (feed by card) or `people` (members and roles). The response's `tab` field tells which shape came back. A project the person cannot read is `not_found`.",
    pathParams: z.object({ slug: ProjectPageQuery.shape.slug }),
    query: ProjectPageQuery.omit({ slug: true }),
    response: ProjectPageResponse,
    responseName: "ProjectPage",
  },
  {
    path: "/projects/:slug/objectives",
    tag: "Projects",
    summary: "Project objectives",
    description:
      "The project's objectives (`status=active|closed`, both by default): active first, then closed, latest closed first; each with its verdict, reference counts (never progress) and linked cards. A project the person cannot read is `not_found`.",
    pathParams: z.object({ slug: ProjectObjectivesQuery.shape.slug }),
    query: ProjectObjectivesQuery.omit({ slug: true }),
    response: ProjectObjectivesResponse,
    responseName: "ProjectObjectives",
  },
  {
    path: "/objectives/:ref",
    tag: "Projects",
    summary: "Objective",
    description:
      "One objective by ref (`SOLAR-O1`): the objective, its linked cards and its history (created, field_changed, closed), newest first. `not_found` unless the person reads its project.",
    pathParams: ObjectivePageInput,
    response: ObjectivePageResponse,
    responseName: "ObjectivePage",
  },
];

/** GET routes deliberately left out of the document, in Hono path syntax. */
export const UNDOCUMENTED_GET_ROUTES = [
  "/openapi.json",
  "/me/tokens", // session only
  "/admin/*", // session only
];

type JsonSchema = Record<string, unknown>;

function jsonSchema(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const out = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonSchema;
  delete out.$schema;
  return out;
}

/**
 * Responses may gain fields without a new API version, so `additionalProperties: false` (what Zod
 * emits for output objects) is dropped: a consumer validating strictly must not break on a new field.
 */
function openObjects(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(openObjects);
  if (value === null || typeof value !== "object") return value;
  const out: JsonSchema = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "additionalProperties" && child === false) continue;
    if (key === "$schema" || key === "$id") continue;
    out[key] = openObjects(child);
  }
  return out;
}

/**
 * Response bodies and the named building blocks they share (every exported `*Schema` object or enum
 * in the contracts: Card, Person, Event…) as `components.schemas`, linked by `$ref`. Components no
 * documented response reaches are dropped.
 */
function componentSchemas(): Record<string, JsonSchema> {
  const registry = z.registry<{ id: string }>();
  registry.add(CaldoErrorSchema, { id: "Error" });
  for (const route of DOCUMENTED_ROUTES) {
    if (!registry.has(route.response)) registry.add(route.response, { id: route.responseName });
  }
  for (const [name, value] of Object.entries(contracts)) {
    if (!name.endsWith("Schema") || registry.has(value as z.ZodType)) continue;
    if (value instanceof z.ZodObject || value instanceof z.ZodEnum) {
      registry.add(value, { id: name.replace(/Schema$/, "") });
    }
  }
  const { schemas } = z.toJSONSchema(registry, {
    io: "output",
    unrepresentable: "any",
    uri: (id) => `#/components/schemas/${id}`,
  });

  const reached = new Set<string>();
  const visit = (id: string) => {
    if (reached.has(id)) return;
    reached.add(id);
    for (const [, ref] of JSON.stringify(schemas[id]).matchAll(/"#\/components\/schemas\/([^"]+)"/g)) visit(ref!);
  };
  visit("Error");
  for (const route of DOCUMENTED_ROUTES) visit(route.responseName);
  return Object.fromEntries(
    Object.keys(schemas)
      .filter((id) => reached.has(id))
      .sort()
      .map((id) => [id, openObjects(schemas[id]) as JsonSchema]),
  );
}

/** `/cards/:ref` → `/cards/{ref}`. */
export function openApiPath(path: string): string {
  return path.replace(/:([A-Za-z_]+)/g, "{$1}");
}

function parametersOf(route: DocumentedRoute) {
  const params: Record<string, unknown>[] = [];
  const add = (where: "path" | "query", object: AnyObject | undefined) => {
    if (!object) return;
    const schema = jsonSchema(object, "input");
    const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
    const required = new Set((schema.required as string[] | undefined) ?? []);
    for (const [name, property] of Object.entries(properties)) {
      const { description, ...propertySchema } = property;
      const isList = route.listParams?.includes(name) ?? false;
      params.push({
        name,
        in: where,
        required: where === "path" || required.has(name),
        ...(description !== undefined && {
          description: isList ? `${description} Repeat the parameter or separate values with commas.` : description,
        }),
        ...(isList && { style: "form", explode: true }),
        schema: propertySchema,
      });
    }
  };
  add("path", route.pathParams);
  add("query", route.query);
  return params;
}

const ERROR_RESPONSES = {
  "400": { $ref: "#/components/responses/BadRequest" },
  "401": { $ref: "#/components/responses/Unauthorized" },
  "404": { $ref: "#/components/responses/NotFound" },
  "500": { $ref: "#/components/responses/InternalError" },
};

function errorResponse(description: string) {
  return {
    description,
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
  };
}

/** `/people/:handle/day` → `getPeopleHandleDay`. */
function operationIdOf(route: DocumentedRoute): string {
  const words = route.path.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return `get${words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join("")}`;
}

export function buildOpenApiDocument() {
  const paths: Record<string, unknown> = {};
  const schemas = componentSchemas();

  for (const route of DOCUMENTED_ROUTES) {
    const parameters = parametersOf(route);
    paths[openApiPath(route.path)] = {
      get: {
        operationId: operationIdOf(route),
        tags: [route.tag],
        summary: route.summary,
        description: route.description,
        ...(route.public && { security: [] }),
        ...(parameters.length > 0 && { parameters }),
        responses: {
          "200": {
            description: "OK",
            content: { "application/json": { schema: { $ref: `#/components/schemas/${route.responseName}` } } },
          },
          ...(route.public ? {} : ERROR_RESPONSES),
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Caldo API",
      version: "1.0.0",
      description: [
        "Read-only access to Caldo's cards, feed, people and projects for other platforms.",
        "",
        "**Authentication.** Send a personal token as `Authorization: Bearer caldo_pat_…`. Create it under Tokens at `/settings/agents` while signed in as the account the platform acts as; it is shown once. The token reads exactly what that person can read: give the account the viewer role on the projects the platform needs.",
        "",
        "**Conventions.** Cards are addressed by ref (`SOLAR-42`), people by handle without `@`, projects by slug. Days are `YYYY-MM-DD`, instants ISO 8601 with offset. A project or card the token cannot read answers `not_found`, never `forbidden`.",
        "",
        "**Errors.** Every error has the body `{ code, message, missing? }`; `message` is in English. `missing_fields` and `invalid_value` are 400, a missing or invalid token is 401, `not_found` is 404.",
      ].join("\n"),
    },
    servers: [{ url: "/api/v1" }],
    security: [{ bearerAuth: [] }],
    tags: [
      { name: "Cards", description: "Cards: the unit of work, addressed by ref." },
      { name: "Feed", description: "What moved, newest first." },
      { name: "People", description: "A person's queue and day; the team." },
      { name: "Projects", description: "One project's open, done, activity and people views." },
      { name: "Meta", description: "Service status." },
    ],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Personal token (`caldo_pat_…`), created at /settings/agents.",
        },
      },
      schemas,
      responses: {
        BadRequest: errorResponse("Invalid input: `missing_fields` (lists `missing`) or `invalid_value`."),
        Unauthorized: errorResponse("Missing, unknown or revoked token (code `forbidden`)."),
        NotFound: errorResponse("Unknown ref, project or person, or one the token cannot read."),
        InternalError: {
          description: "Unexpected server error.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { code: { const: "internal_error" }, message: { type: "string" } },
                required: ["code", "message"],
              },
            },
          },
        },
      },
    },
  };
}
