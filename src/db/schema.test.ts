import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as s from "./schema";
import { createTestDb, type TestDb } from "./testing";

async function seed(db: TestDb) {
  const [org] = await db.insert(s.organization).values({ slug: "solar", name: "SOLAR" }).returning();
  const [user] = await db
    .insert(s.user)
    .values({ organizationId: org.id, handle: "ralf", displayName: "ralf" })
    .returning();
  const [project] = await db
    .insert(s.project)
    .values({ organizationId: org.id, slug: "SOLAR", name: "SOLAR" })
    .returning();
  return { org, user, project };
}

function cardValues(base: Awaited<ReturnType<typeof seed>>, number = 1) {
  return {
    organizationId: base.org.id,
    projectId: base.project.id,
    number,
    title: "Publicar release",
    createdById: base.user.id,
    createdVia: "claude-code",
    requesterId: base.user.id,
  };
}

describe("schema", () => {
  it("applies the migrations cleanly and creates every v0 table", async () => {
    const db = await createTestDb();
    const res = await db.execute(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    );
    const names = res.rows.map((r) => r.table_name);
    expect(names).toEqual(
      expect.arrayContaining([
        "api_token",
        "card",
        "card_event",
        "card_follow",
        "check_in",
        "identity",
        "org_member",
        "organization",
        "project",
        "project_member",
        "session",
        "subtask",
        "user",
      ]),
    );
    expect(names).not.toContain("legacy_card");
  });

  it("round-trips org, user, project, card and event with database defaults", async () => {
    const db = await createTestDb();
    const base = await seed(db);
    expect(base.org.timezone).toBe("America/Sao_Paulo");
    expect(base.org.staleDays).toBe(3);
    expect(base.project.cardSeq).toBe(0);

    const [card] = await db.insert(s.card).values(cardValues(base)).returning();
    expect(card.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(card.status).toBe("inbox");
    expect(card.ownerId).toBeNull();
    expect(card.createdAt).toBeInstanceOf(Date);
    expect(card.updatedAt).toBeInstanceOf(Date);

    const [event] = await db
      .insert(s.cardEvent)
      .values({
        organizationId: base.org.id,
        cardId: card.id,
        actorId: base.user.id,
        client: "claude-code",
        type: "status_changed",
        data: { before: "inbox", after: "todo" },
      })
      .returning();
    const read: s.CardEvent | undefined = (
      await db.select().from(s.cardEvent).where(eq(s.cardEvent.id, event.id))
    )[0];
    expect(read?.data).toEqual({ before: "inbox", after: "todo" });
    expect(read?.cardId).toBe(card.id);
  });

  it("rejects duplicate unique keys", async () => {
    const db = await createTestDb();
    const base = await seed(db);
    const { org, user, project } = base;

    await db.insert(s.identity).values({
      organizationId: org.id,
      userId: user.id,
      provider: "github",
      providerUserId: "123",
    });
    await expect(
      db.insert(s.identity).values({
        organizationId: org.id,
        userId: user.id,
        provider: "github",
        providerUserId: "123",
      }),
    ).rejects.toThrow();
    // Same provider id under another provider is fine.
    await db.insert(s.identity).values({
      organizationId: org.id,
      userId: user.id,
      provider: "wallet",
      providerUserId: "123",
    });

    await expect(
      db.insert(s.user).values({ organizationId: org.id, handle: "ralf", displayName: "Other" }),
    ).rejects.toThrow();
    await expect(
      db.insert(s.project).values({ organizationId: org.id, slug: "SOLAR", name: "Dup" }),
    ).rejects.toThrow();

    await db.insert(s.card).values(cardValues(base, 1));
    await expect(db.insert(s.card).values(cardValues(base, 1))).rejects.toThrow();
    await db.insert(s.card).values(cardValues(base, 2));

    const token = {
      organizationId: org.id,
      userId: user.id,
      name: "laptop",
      tokenHash: "a".repeat(64),
      prefix: "caldo_pat_ab12",
    };
    await db.insert(s.apiToken).values(token);
    await expect(db.insert(s.apiToken).values(token)).rejects.toThrow();

    // Project slug is unique per org, not globally.
    const [org2] = await db.insert(s.organization).values({ slug: "other", name: "Other" }).returning();
    await db.insert(s.project).values({ organizationId: org2.id, slug: project.slug, name: "SOLAR" });
  });

  it("enforces the card_follow primary key and allows several check-ins a day", async () => {
    const db = await createTestDb();
    const base = await seed(db);
    const [card] = await db.insert(s.card).values(cardValues(base)).returning();

    const follow = { organizationId: base.org.id, cardId: card.id, userId: base.user.id };
    await db.insert(s.cardFollow).values({ ...follow, reason: "auto" });
    await expect(db.insert(s.cardFollow).values(follow)).rejects.toThrow();

    const checkIn = { organizationId: base.org.id, userId: base.user.id, kind: "in" as const, day: "2026-11-10" };
    await db.insert(s.checkIn).values(checkIn);
    await db.insert(s.checkIn).values(checkIn);
    const rows = await db.select().from(s.checkIn);
    expect(rows).toHaveLength(2);
  });

  it("rejects invalid enum values and out-of-range titles", async () => {
    const db = await createTestDb();
    const base = await seed(db);
    await expect(
      db.insert(s.card).values({ ...cardValues(base), status: "bogus" as never }),
    ).rejects.toThrow();
    await expect(db.insert(s.card).values({ ...cardValues(base), title: "ab" })).rejects.toThrow();
  });
});
