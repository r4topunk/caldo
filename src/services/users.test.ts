import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { identity, organization, orgMember, user } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedOrgAndUser } from "@/server/auth/test-fixtures";
import { findOrCreateGithubUser, resolveUserOrganizationId } from "./users";

let db: TestDb;
let seeded: Awaited<ReturnType<typeof seedOrgAndUser>>;

beforeEach(async () => {
  db = await createTestDb();
  seeded = await seedOrgAndUser(db, { handle: "ralf" });
});

describe("findOrCreateGithubUser", () => {
  it("attaches to a seeded user by handle, case-insensitive, then finds the identity", async () => {
    const first = await findOrCreateGithubUser(db, { id: 101, login: "RALF", avatar_url: "https://a/1" });
    expect(first.outcome).toBe("attached");
    expect(first.user.id).toBe(seeded.user.id);
    expect(first.user.avatarUrl).toBe("https://a/1");

    const ids = await db.select().from(identity).where(eq(identity.userId, seeded.user.id));
    expect(ids).toMatchObject([{ provider: "github", providerUserId: "101" }]);

    const again = await findOrCreateGithubUser(db, { id: 101, login: "renamed" });
    expect(again).toMatchObject({ outcome: "existing", user: { id: seeded.user.id } });
  });

  it("fills the display name from GitHub only while it is the handle, keeps a name set in Caldo, refreshes the avatar", async () => {
    const first = await findOrCreateGithubUser(db, {
      id: 101,
      login: "ralf",
      name: "Renato",
      avatar_url: "https://a/1",
    });
    expect(first.user).toMatchObject({ displayName: "Renato", avatarUrl: "https://a/1" });

    const changed = await findOrCreateGithubUser(db, {
      id: 101,
      login: "ralf",
      name: " Renato B ",
      avatar_url: "https://a/2",
    });
    expect(changed).toMatchObject({
      outcome: "existing",
      user: { displayName: "Renato", avatarUrl: "https://a/2" },
    });

    const blank = await findOrCreateGithubUser(db, { id: 101, login: "ralf", name: "  ", avatar_url: null });
    expect(blank.user).toMatchObject({ displayName: "Renato", avatarUrl: "https://a/2" });
    const [row] = await db.select().from(user).where(eq(user.id, seeded.user.id));
    expect(row).toMatchObject({ displayName: "Renato", avatarUrl: "https://a/2" });
  });

  it("does not attach to a seeded user that already has a github identity", async () => {
    await findOrCreateGithubUser(db, { id: 101, login: "ralf" });
    const other = await findOrCreateGithubUser(db, { id: 202, login: "ralf", name: "Someone" });
    expect(other.outcome).toBe("created");
    expect(other.user.id).not.toBe(seeded.user.id);
    expect(other.user.handle).toBe("ralf-202");
  });

  it("creates a user with no memberships in the default organization", async () => {
    const res = await findOrCreateGithubUser(db, { id: 303, login: "newbie", name: null });
    expect(res.outcome).toBe("created");
    expect(res.user).toMatchObject({ handle: "newbie", displayName: "newbie", organizationId: seeded.org.id });
    expect(await db.select().from(orgMember).where(eq(orgMember.userId, res.user.id))).toEqual([]);
    expect(await resolveUserOrganizationId(db, res.user)).toBe(seeded.org.id);
  });

  it("resolves the organization from the membership", async () => {
    const [other] = await db.insert(organization).values({ slug: "other", name: "Other" }).returning();
    const [u] = await db
      .insert(user)
      .values({ organizationId: seeded.org.id, handle: "x", displayName: "x" })
      .returning();
    await db.insert(orgMember).values({ organizationId: other.id, userId: u.id });
    expect(await resolveUserOrganizationId(db, u)).toBe(other.id);
  });
});
