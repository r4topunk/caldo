import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedOrgAndUser } from "@/server/auth/test-fixtures";
import {
  createSession,
  getActiveSession,
  revokeSession,
  SESSION_TTL_MS,
  signSessionId,
  verifySignedSessionId,
} from "./sessions";

const SECRET = "test-only-session-secret";
const ID = "4f9c2a8e-1b3d-4c5e-8f7a-0123456789ab";

describe("session cookie signature", () => {
  it("round-trips a signed id", () => {
    expect(verifySignedSessionId(signSessionId(ID, SECRET), SECRET)).toBe(ID);
  });

  it("rejects a tampered id, a tampered signature, another secret and garbage", () => {
    const signed = signSessionId(ID, SECRET);
    const otherId = "00000000-1b3d-4c5e-8f7a-0123456789ab";
    expect(verifySignedSessionId(otherId + signed.slice(ID.length), SECRET)).toBeNull();
    const last = signed.at(-1) === "A" ? "B" : "A";
    expect(verifySignedSessionId(signed.slice(0, -1) + last, SECRET)).toBeNull();
    expect(verifySignedSessionId(signed, "another-secret")).toBeNull();
    expect(verifySignedSessionId(ID, SECRET)).toBeNull();
    expect(verifySignedSessionId("", SECRET)).toBeNull();
    expect(verifySignedSessionId(undefined, SECRET)).toBeNull();
    expect(verifySignedSessionId("x.y", SECRET)).toBeNull();
  });
});

describe("session rows", () => {
  let db: TestDb;
  let ids: { userId: string; organizationId: string };

  beforeEach(async () => {
    db = await createTestDb();
    const { org, user } = await seedOrgAndUser(db);
    ids = { userId: user.id, organizationId: org.id };
  });

  it("creates a 30-day session that expires", async () => {
    const now = new Date("2026-11-10T12:00:00Z");
    const s = await createSession({ db, now }, ids);
    expect(s.expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_MS);
    expect((await getActiveSession({ db, now }, s.id))?.userId).toBe(ids.userId);

    const almost = new Date(now.getTime() + SESSION_TTL_MS - 1);
    expect(await getActiveSession({ db, now: almost }, s.id)).not.toBeNull();
    const after = new Date(now.getTime() + SESSION_TTL_MS);
    expect(await getActiveSession({ db, now: after }, s.id)).toBeNull();
  });

  it("revokes a session", async () => {
    const s = await createSession({ db }, ids);
    await revokeSession({ db }, s.id);
    expect(await getActiveSession({ db }, s.id)).toBeNull();
    await expect(revokeSession({ db }, s.id)).resolves.toBeUndefined();
  });

  it("returns null for unknown or malformed ids", async () => {
    expect(await getActiveSession({ db }, ID)).toBeNull();
    expect(await getActiveSession({ db }, "nope")).toBeNull();
  });
});
