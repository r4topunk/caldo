import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttentionResponse, ProjectFeedResponse } from "@/contracts";
import { getAttention } from "@/services/attention";
import type { Ctx } from "@/services/context";
import { getFeedByProject } from "@/services/project-feed";
import { card, cardEvent, organization, orgMember, project, user } from "./schema";
import { DEMO_CARDS, seedDemo } from "./seed-demo";
import { createTestDb, type TestDb } from "./testing";

// Wednesday 2026-11-11, 20:00 in São Paulo: every demo event of the day is in the past.
const NOW = new Date("2026-11-11T23:00:00.000Z");

async function counts(db: TestDb) {
  return {
    user: (await db.select().from(user)).length,
    orgMember: (await db.select().from(orgMember)).length,
    project: (await db.select().from(project)).length,
    card: (await db.select().from(card)).length,
    cardEvent: (await db.select().from(cardEvent)).length,
  };
}

async function adminCtx(db: TestDb): Promise<Ctx> {
  const [admin] = await db.select().from(user).where(eq(user.handle, "ana"));
  const [org] = await db.select().from(organization);
  return { db, actor: { userId: admin.id, organizationId: org.id, client: "web" }, now: () => NOW };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("seedDemo", () => {
  it("is idempotent and reuses the seeded admin", async () => {
    const db = await createTestDb();
    expect(await seedDemo(db, NOW)).toEqual({ cardsCreated: DEMO_CARDS.length, cardsSkipped: 0 });
    const first = await counts(db);
    expect(await seedDemo(db, NOW)).toEqual({ cardsCreated: 0, cardsSkipped: DEMO_CARDS.length });
    expect(await counts(db)).toEqual(first);
    expect(first.user).toBe(7);
    expect(first.card).toBe(DEMO_CARDS.length);
    expect((await db.select().from(user).where(eq(user.handle, "ana")))[0]).toMatchObject({
      displayName: "Ana",
      avatarUrl: null,
    });
  });

  it("lets the admin parameter replace the first demo person", async () => {
    const db = await createTestDb();
    await seedDemo(db, NOW, { handle: "dev-login", displayName: "Dev" });
    const users = await db.select().from(user);
    expect(users).toHaveLength(7);
    expect(users.some((u) => u.handle === "ana")).toBe(false);
    const [admin] = users.filter((u) => u.handle === "dev-login");
    expect(admin.displayName).toBe("Dev");
    const [member] = await db.select().from(orgMember).where(eq(orgMember.userId, admin.id));
    expect(member.role).toBe("admin");
    const [org] = await db.select().from(organization);
    const ctx: Ctx = { db, actor: { userId: admin.id, organizationId: org.id, client: "web" }, now: () => NOW };
    // The first person's cards and attention items follow the replaced login.
    expect((await getAttention(ctx)).items.length).toBeGreaterThan(0);
  });

  it("refuses to run in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemo(await createTestDb(), NOW)).rejects.toThrow(/production/);
  });

  it("gives the feed and the attention queue", async () => {
    const db = await createTestDb();
    await seedDemo(db, NOW);
    const ctx = await adminCtx(db);

    const today = ProjectFeedResponse.parse(await getFeedByProject(ctx));
    expect(today.from).toBe("2026-11-11");
    expect(today.projects.map((p) => p.slug)).toEqual(["BIRCH", "SOLAR", "SAGE", "NIMBUS", "GROVE"]);
    expect(today.projects.flatMap((p) => p.cards)).toHaveLength(10);
    const birch = today.projects[0];
    expect(birch).toMatchObject({ icon_url: null, summary: { waiting: 1, doing: 2, request: 1 } });
    expect(today.projects.every((p) => p.icon_url === null)).toBe(true);

    const week = ProjectFeedResponse.parse(await getFeedByProject(ctx, { period: "week" }));
    expect(week.from).toBe("2026-11-09");
    expect(week.projects.flatMap((p) => p.cards)).toHaveLength(15);
    expect(week.projects.map((p) => p.slug)).toContain("KITE");

    const attention = AttentionResponse.parse(await getAttention(ctx));
    // Only the admin's own: other people's overdue waits and stale cards are the team's queue.
    expect(attention.items.map((i) => [i.kind, i.title])).toEqual([
      ["request", "Revisar o texto da página de preços antes do envio"],
      ["stale", "Ligar o domínio example.com na landing nova"],
    ]);
    expect(attention.items[1]).toMatchObject({ idle_business_days: 3 });
  });
});
