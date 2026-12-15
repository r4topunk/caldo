import { Hono } from "hono";
import { api } from "./api";
import { auth } from "./auth";
import { mcp } from "./mcp";
import { oauth, wellKnown } from "./oauth";

/**
 * The single Hono app. Next mounts it through the catch-all route handlers for
 * /api/v1, /mcp, /auth, /oauth and /.well-known (see src/app/*), so paths here are the full URL paths.
 */
export const app = new Hono();

app.route("/api/v1", api);
app.route("/mcp", mcp);
app.route("/auth", auth);
app.route("/oauth", oauth);
app.route("/.well-known", wellKnown);
