import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { apiToken } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { isOcaError } from "@/domain/errors";
import { seedOrgAndUser } from "@/server/auth/test-fixtures";
import type { Ctx } from "./context";
import { createToken, hashToken, listTokens, revokeToken, verifyToken } from "./tokens";

let db: TestDb;
let ctx: Ctx;

beforeEach(async () => {
  db = await createTestDb();
  const { org, user } = await seedOrgAndUser(db);
  ctx = { db, actor: { userId: user.id, organizationId: org.id, client: "web" } };
});

describe("personal tokens", () => {
  it("creates a oca_pat_ token, returns the secret once and stores only its hash", async () => {
    const { token, secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    expect(secret).toMatch(/^oca_pat_[A-Za-z0-9_-]{43}$/);
    expect(token.prefix).toBe(secret.slice(0, "oca_pat_".length + 6));
    expect(token.client_label).toBe("claude-code");

    const [row] = await db.select().from(apiToken).where(eq(apiToken.id, token.id));
    expect(row.tokenHash).not.toBe(secret);
    expect(row.tokenHash).toBe(hashToken(secret));
    expect(row.tokenHash).not.toContain(secret.slice(10));
  });

  it("refuses a person outside the organization (removed or never added)", async () => {
    const fresh = await createTestDb();
    const { org, user } = await seedOrgAndUser(fresh, { member: false });
    const outsider: Ctx = { db: fresh, actor: { userId: user.id, organizationId: org.id, client: "web" } };
    const err = await createToken(outsider, { name: "laptop", client_label: "claude-code" }).catch((e: unknown) => e);
    expect(isOcaError(err) && err.code).toBe("forbidden");
    expect(await fresh.select().from(apiToken)).toHaveLength(0);
  });

  it("generates a different secret each time", async () => {
    const a = await createToken(ctx, { name: "a", client_label: "claude-code" });
    const b = await createToken(ctx, { name: "b", client_label: "claude-code" });
    expect(a.secret).not.toBe(b.secret);
  });

  it("requires client_label and name", async () => {
    const err = await createToken(ctx, { name: " " }).catch((e: unknown) => e);
    expect(isOcaError(err) && err.toJSON()).toEqual({
      code: "missing_fields",
      message: "To create the token, missing: name, client_label",
      missing: ["name", "client_label"],
    });
  });

  it("lists tokens without the secret or hash", async () => {
    const { secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    const { tokens } = await listTokens(ctx);
    expect(tokens).toHaveLength(1);
    const serialized = JSON.stringify(tokens);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(hashToken(secret));
    expect(Object.keys(tokens[0]).sort()).toEqual(
      ["client_label", "created_at", "id", "last_used_at", "name", "prefix", "revoked_at"].sort(),
    );
  });

  it("verifies a valid token and rejects unknown, malformed and revoked ones", async () => {
    const { token, secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    expect((await verifyToken({ db }, secret))?.id).toBe(token.id);
    expect(await verifyToken({ db }, "oca_pat_unknown")).toBeNull();
    expect(await verifyToken({ db }, "not-a-token")).toBeNull();

    const revoked = await revokeToken(ctx, { id: token.id });
    expect(revoked.revoked_at).not.toBeNull();
    expect(await verifyToken({ db }, secret)).toBeNull();
    expect((await listTokens(ctx)).tokens[0].revoked_at).not.toBeNull();
  });

  it("does not let another user revoke a token (not_found)", async () => {
    const { token } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    const other: Ctx = { ...ctx, actor: { ...ctx.actor, userId: crypto.randomUUID() } };
    const err = await revokeToken(other, { id: token.id }).catch((e: unknown) => e);
    expect(isOcaError(err) && err.code).toBe("not_found");
  });

  it("updates last_used_at at most once a minute", async () => {
    const { token, secret } = await createToken(ctx, { name: "laptop", client_label: "claude-code" });
    const t0 = new Date("2026-11-10T12:00:00Z");
    const lastUsed = async () =>
      (await db.select().from(apiToken).where(eq(apiToken.id, token.id)))[0].lastUsedAt;

    await verifyToken({ db, now: t0 }, secret);
    expect(await lastUsed()).toEqual(t0);
    await verifyToken({ db, now: new Date(t0.getTime() + 30_000) }, secret);
    expect(await lastUsed()).toEqual(t0);
    const t1 = new Date(t0.getTime() + 60_000);
    await verifyToken({ db, now: t1 }, secret);
    expect(await lastUsed()).toEqual(t1);
  });
});
