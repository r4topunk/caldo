import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { requireEnv } from "@/lib/env";
import * as schema from "./schema";
import type { Db } from "./types";

export type { Db } from "./types";

let cached: Db | undefined;

/**
 * Production database (postgres-js + drizzle). Server only.
 * Created on first call so importing this module never needs DATABASE_URL.
 */
export function getDb(): Db {
  if (!cached) {
    // prepare: false keeps the client compatible with transaction-mode poolers (Supabase).
    const sql = postgres(requireEnv("DATABASE_URL"), { prepare: false });
    cached = drizzle(sql, { schema, casing: "snake_case" });
  }
  return cached;
}
