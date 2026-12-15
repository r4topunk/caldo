/**
 * LOCAL DEMO ONLY. Mints credentials for a seeded user without GitHub:
 *   tsx --env-file=.env.local scripts/demo/auth.ts session <handle>   -> signed `caldo_session` cookie value
 *   tsx --env-file=.env.local scripts/demo/auth.ts token <handle> [client] -> personal token for /mcp (Bearer)
 * Refuses NODE_ENV=production.
 */
import { eq } from "drizzle-orm";
import { getDb } from "../../src/db/client";
import { user } from "../../src/db/schema";
import { createSession, signSessionId } from "../../src/services/sessions";
import { createToken } from "../../src/services/tokens";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("demo auth refuses NODE_ENV=production");
  const [kind, handle, client = "claude-code"] = process.argv.slice(2);
  if (!kind || !handle) throw new Error("usage: auth.ts session|token <handle> [client]");
  const db = getDb();
  const [u] = await db.select().from(user).where(eq(user.handle, handle));
  if (!u) throw new Error(`no user ${handle}`);
  if (kind === "session") {
    const s = await createSession({ db }, { userId: u.id, organizationId: u.organizationId });
    console.log(signSessionId(s.id, process.env.SESSION_SECRET ?? ""));
  } else if (kind === "token") {
    const out = await createToken(
      { db, actor: { userId: u.id, organizationId: u.organizationId, client: "web" } } as never,
      { name: `demo ${client}`, client_label: client },
    );
    console.log(out.secret);
  } else throw new Error(`unknown kind ${kind}`);
  process.exit(0);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
