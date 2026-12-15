/**
 * Fails (exit 1) when src/db/schema.ts differs from the latest migration snapshot,
 * or when the migration history is inconsistent. Non-mutating: nothing is written.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../src/db/schema";

const migrationsDir = join(process.cwd(), "src/db/migrations");
const metaDir = join(migrationsDir, "meta");

const snapshots = existsSync(metaDir)
  ? readdirSync(metaDir)
      .filter((f) => f.endsWith("_snapshot.json"))
      .sort()
  : [];

if (snapshots.length > 0) {
  const check = spawnSync(
    process.execPath,
    ["node_modules/drizzle-kit/bin.cjs", "check"],
    { stdio: "inherit" },
  );
  if (check.status !== 0) process.exit(check.status ?? 1);
}

const latest = snapshots.at(-1);
const prev = latest
  ? JSON.parse(readFileSync(join(metaDir, latest), "utf8"))
  : generateDrizzleJson({});
const current = generateDrizzleJson(schema, undefined, undefined, "snake_case");

async function main() {
  const statements = await generateMigration(prev, current);
  if (statements.length > 0) {
    console.error("db:check failed: schema has changes with no migration. Run `pnpm db:generate`.\n");
    console.error(statements.join("\n"));
    process.exit(1);
  }
  console.log("db:check ok: schema and migrations are in sync.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
