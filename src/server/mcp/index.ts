/**
 * MCP endpoint, mounted at /mcp by app.ts. Streamable HTTP, stateless: every POST builds a fresh
 * server and transport for the authenticated actor and answers with plain JSON (no session, no SSE).
 * Agents authenticate with an OAuth access token issued by /oauth/token for this resource (A4) or a
 * personal token (`caldo_pat_…`, for scripts and headless agents); cookies are refused. Without a
 * valid credential the answer is 401 with `WWW-Authenticate` pointing at the resource metadata.
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { OAUTH_ACCESS_PREFIX } from "@/contracts/oauth";
import { authenticate, getRequestDb, type AuthEnv } from "@/server/auth";
import { appOrigin } from "@/server/auth/config";
import { resourceMetadataUrl } from "@/server/oauth/metadata";
import type { Ctx } from "@/services/context";
import { verifyAccessToken } from "@/services/oauth";
import { createMcpServer } from "./server";

export { createMcpServer, SERVER_INFO, toolError } from "./server";
export {
  AGENT_RULES,
  CONFIRMATION_FORMAT,
  ERROR_HANDLING,
  ROUTINE,
  SERVER_INSTRUCTIONS,
} from "./instructions";
export { TOOLS } from "./tools";

const UNAUTHORIZED = {
  code: "forbidden",
  message:
    "Connect the agent through the /mcp address and sign in with GitHub, or send a personal token (Authorization: Bearer caldo_pat_…).",
} as const;

/** APP_URL when set; the request origin only where no env exists (unit tests of the bare app). */
function publicOrigin(c: Context): string {
  return process.env.APP_URL ? appOrigin() : new URL(c.req.url).origin;
}

function unauthorized(c: Context, presented: boolean) {
  const params = [`resource_metadata="${resourceMetadataUrl(publicOrigin(c))}"`];
  if (presented) params.push('error="invalid_token"');
  c.header("WWW-Authenticate", `Bearer ${params.join(", ")}`);
  return c.json(UNAUTHORIZED, 401);
}

/** OAuth access token for this resource, or a personal token. Never the browser session. */
export const requireToken = createMiddleware<AuthEnv>(async (c, next) => {
  // No bearer header: refuse before touching the database or the session cookie.
  const header = c.req.header("authorization");
  if (!header) return unauthorized(c, false);

  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(header)?.[1];
  if (bearer?.startsWith(OAUTH_ACCESS_PREFIX)) {
    const access = await verifyAccessToken({ db: getRequestDb(c), issuer: appOrigin() }, bearer);
    if (!access) return unauthorized(c, true);
    c.set("actor", {
      userId: access.userId,
      organizationId: access.organizationId,
      client: access.clientLabel,
    });
    await next();
    return;
  }

  const auth = await authenticate(c);
  if (!auth || auth.via !== "token") return unauthorized(c, true);
  c.set("actor", auth.actor);
  c.set("authUser", auth.user);
  await next();
});

function methodNotAllowed() {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null },
    { status: 405, headers: { Allow: "POST" } },
  );
}

export const mcp = new Hono<AuthEnv>();

mcp.use("*", requireToken);

mcp.post("/", async (c) => {
  const ctx: Ctx = { db: getRequestDb(c), actor: c.get("actor") };
  const server = createMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(c.req.raw);
  } finally {
    // With JSON responses the body is fully built before handleRequest resolves.
    await server.close();
  }
});

// Stateless: no standalone SSE stream (GET) and no session to delete (DELETE).
mcp.get("/", methodNotAllowed);
mcp.delete("/", methodNotAllowed);
