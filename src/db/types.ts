import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/**
 * Database handle shared by both drivers: postgres-js in production, PGlite in tests.
 * Services depend on this type only, never on a concrete driver.
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
