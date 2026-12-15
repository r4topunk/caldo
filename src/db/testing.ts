import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";

export type { Db } from "./types";

const migrationsFolder = fileURLToPath(new URL("./migrations", import.meta.url));

export type TestDb = PgliteDatabase<typeof schema> & { $client: PGlite };

// Booting PGlite and running the migrations costs ~1s per database; loading a dump of an
// already-migrated data dir costs ~0.1s. Migrate once per test file, then clone from the dump.
let migratedDump: Promise<Blob> | undefined;

async function migrateAndDump(): Promise<Blob> {
  const client = new PGlite();
  const db = drizzle(client, { schema, casing: "snake_case" });
  if (existsSync(`${migrationsFolder}/meta/_journal.json`)) {
    await migrate(db, { migrationsFolder });
  }
  const dump = await client.dumpDataDir("none");
  await client.close();
  return dump;
}

// Each PGlite instance holds ~100MB until closed. src/db/test-setup.ts closes the ones opened
// inside a test after that test, and the rest (beforeAll, module scope) after the file.
let openedInTest: PGlite[] | undefined;
const openedInFile: PGlite[] = [];

export function beginTestDbScope(): void {
  openedInTest = [];
}

export async function endTestDbScope(): Promise<void> {
  const clients = openedInTest ?? [];
  openedInTest = undefined;
  await closeAll(clients);
}

export async function closeFileTestDbs(): Promise<void> {
  await closeAll(openedInFile.splice(0));
}

async function closeAll(clients: PGlite[]): Promise<void> {
  await Promise.all(clients.filter((c) => !c.closed).map((c) => c.close()));
}

/**
 * Fresh in-memory Postgres (PGlite) with every migration in src/db/migrations applied.
 * Works with zero migrations. Each call returns an isolated database.
 * `TestDb` is assignable to `Db`, so it can be passed straight into a service ctx.
 */
export async function createTestDb(): Promise<TestDb> {
  migratedDump ??= migrateAndDump();
  const client = new PGlite({ loadDataDir: await migratedDump });
  (openedInTest ?? openedInFile).push(client);
  return drizzle(client, { schema, casing: "snake_case" });
}
