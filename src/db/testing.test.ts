import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createTestDb } from "./testing";
import type { Db } from "./types";

describe("createTestDb", () => {
  it("returns a working PGlite database with migrations applied", async () => {
    const db = await createTestDb();
    const shared: Db = db; // TestDb must satisfy the shared Db type
    expect(shared).toBe(db);
    const result = await db.execute(sql`select 1 as ok`);
    expect(result.rows[0]).toEqual({ ok: 1 });
  });

  it("returns an isolated database per call", async () => {
    const a = await createTestDb();
    const b = await createTestDb();
    await a.execute(sql`create table only_in_a (id int)`);
    await expect(b.execute(sql`select * from only_in_a`)).rejects.toThrow();
  });
});
