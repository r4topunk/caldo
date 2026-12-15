import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { organization, orgMember, project, projectMember, user, identity } from "./schema";
import { type SeedConfig, seed } from "./seed";
import { createTestDb } from "./testing";

async function counts(db: Awaited<ReturnType<typeof createTestDb>>) {
  return {
    organization: (await db.select().from(organization)).length,
    user: (await db.select().from(user)).length,
    orgMember: (await db.select().from(orgMember)).length,
    project: (await db.select().from(project)).length,
    projectMember: (await db.select().from(projectMember)).length,
    identity: (await db.select().from(identity)).length,
  };
}

const CONFIG: SeedConfig = {
  organization: { slug: "solar", name: "Solar", timezone: "America/Sao_Paulo" },
  admin: { handle: "ralfdev", displayName: "ralf" },
  projects: [
    { slug: "SOLAR", name: "Solar" },
    { slug: "BIRCH", name: "Birch" },
    { slug: "SWIFT", name: "swift.io" },
  ],
};

describe("seed", () => {
  it("is idempotent: seeding twice yields the same row counts", async () => {
    const db = await createTestDb();
    await seed(db, CONFIG);
    const first = await counts(db);
    await seed(db, CONFIG);
    expect(await counts(db)).toEqual(first);
    expect(first).toEqual({
      organization: 1,
      user: 1,
      orgMember: 1,
      project: 3,
      projectMember: 3,
      identity: 0,
    });
  });

  it("creates the org, uppercase project slugs and an admin in every project", async () => {
    const db = await createTestDb();
    await seed(db, CONFIG);
    const [org] = await db.select().from(organization);
    expect(org).toMatchObject({ slug: "solar", name: "Solar", timezone: "America/Sao_Paulo" });
    const projects = await db.select().from(project);
    expect(projects.map((p) => p.slug).sort()).toEqual(
      ["BIRCH", "SOLAR", "SWIFT"],
    );
    expect(projects.find((p) => p.slug === "SWIFT")?.name).toBe("swift.io");
    const [admin] = await db.select().from(user).where(eq(user.handle, "ralfdev"));
    const [member] = await db.select().from(orgMember).where(eq(orgMember.userId, admin.id));
    expect(member.role).toBe("admin");
  });

  it("rejects a config with a lower case project slug", async () => {
    const db = await createTestDb();
    await expect(seed(db, { ...CONFIG, projects: [{ slug: "web", name: "Web" }] })).rejects.toThrow();
  });
});
