import { and, gte, lt } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { atParam, eventAtSql } from "./events";

describe("atParam", () => {
  // PGlite (tests) accepts a bare Date, postgres-js (production) throws on it: assert on the SQL.
  it("binds an instant compared with eventAtSql as a string", () => {
    const at = eventAtSql("America/Sao_Paulo");
    const start = new Date("2026-11-14T03:00:00.000Z");
    const { params } = new PgDialect().sqlToQuery(and(gte(at, atParam(start)), lt(at, atParam(start)))!);
    expect(params.filter((p) => p instanceof Date)).toEqual([]);
    expect(params).toContain("2026-11-14T03:00:00.000Z");
  });
});
