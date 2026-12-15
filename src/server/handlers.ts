import { handle } from "hono/vercel";
import { app } from "./app";

/** Fetch handler shared by the Next catch-all route handlers. */
export const handler = handle(app);
