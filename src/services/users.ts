/**
 * User lookup and first-login provisioning for GitHub OAuth (spec "Auth").
 *
 * Login order: (1) identity by (github, numeric id); (2) attach to a seeded user whose handle equals
 * the GitHub login (case-insensitive) and who has no github identity yet; (3) create user + identity,
 * with no memberships. An agent member (`user.kind = "agent"`) is never attached in (2): a GitHub
 * account whose login equals an agent's handle gets a new user with a suffixed handle in (3). Every login refreshes the stored display name and avatar from the GitHub
 * profile (the feed shows the GitHub name and photo); a missing value never erases a stored one.
 * Every login of an org member also makes sure they have their personal project.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { identity, organization, orgMember, project, projectMember, user, type User } from "@/db/schema";
import type { Db } from "@/db/types";

export type GithubProfile = {
  id: number;
  login: string;
  name?: string | null;
  avatar_url?: string | null;
};

export type GithubLoginResult = {
  user: User;
  /** How the user was resolved: existing identity, attached to a seeded user, or newly created. */
  outcome: "existing" | "attached" | "created";
};

export async function getUserById(db: Db, id: string): Promise<User | null> {
  const [row] = await db.select().from(user).where(eq(user.id, id)).limit(1);
  return row ?? null;
}

/**
 * Organization the user acts in. v0 assumes one org per user: the org membership when there is one,
 * otherwise the organization on the user row (a user without membership gets no access from can()).
 */
export async function resolveUserOrganizationId(db: Db, u: Pick<User, "id" | "organizationId">): Promise<string> {
  const [m] = await db
    .select({ organizationId: orgMember.organizationId })
    .from(orgMember)
    .where(eq(orgMember.userId, u.id))
    .orderBy(asc(orgMember.createdAt))
    .limit(1);
  return m?.organizationId ?? u.organizationId;
}

/** Default organization for users created on first login: the oldest one (v0 has a single org). */
async function defaultOrganizationId(db: Db): Promise<string> {
  const [org] = await db
    .select({ id: organization.id })
    .from(organization)
    .orderBy(asc(organization.createdAt))
    .limit(1);
  if (!org) throw new Error("No organization exists; run pnpm db:seed before the first login.");
  return org.id;
}

async function handleIsFree(db: Db, handle: string): Promise<boolean> {
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.handle}) = ${handle.toLowerCase()}`)
    .limit(1);
  return !row;
}

/** Copies the GitHub name and avatar onto the user when they changed; absent values are ignored. */
async function refreshProfile(db: Db, current: User, profile: GithubProfile): Promise<User> {
  const patch: Partial<Pick<User, "displayName" | "avatarUrl">> = {};
  // The GitHub name only fills a placeholder (display name still equal to the handle); a name set in Caldo is kept.
  const name = profile.name?.trim();
  if (name && current.displayName === current.handle) patch.displayName = name;
  if (profile.avatar_url && profile.avatar_url !== current.avatarUrl) {
    patch.avatarUrl = profile.avatar_url;
  }
  if (Object.keys(patch).length === 0) return current;
  const [updated] = await db.update(user).set(patch).where(eq(user.id, current.id)).returning();
  return updated;
}

export async function findOrCreateGithubUser(
  db: Db,
  profile: GithubProfile,
): Promise<GithubLoginResult> {
  const providerUserId = String(profile.id);

  const [known] = await db
    .select({ user })
    .from(identity)
    .innerJoin(user, eq(identity.userId, user.id))
    .where(and(eq(identity.provider, "github"), eq(identity.providerUserId, providerUserId)))
    .limit(1);
  if (known) return { user: await refreshProfile(db, known.user, profile), outcome: "existing" };

  return db.transaction(async (tx) => {
    const [seeded] = await tx
      .select()
      .from(user)
      .where(
        and(
          sql`lower(${user.handle}) = ${profile.login.toLowerCase()}`,
          eq(user.kind, "person"),
          sql`not exists (select 1 from ${identity} where ${identity.userId} = ${user.id} and ${identity.provider} = 'github')`,
        ),
      )
      .limit(1);

    if (seeded) {
      await tx.insert(identity).values({
        organizationId: seeded.organizationId,
        userId: seeded.id,
        provider: "github",
        providerUserId,
      });
      return { user: await refreshProfile(tx, seeded, profile), outcome: "attached" as const };
    }

    const organizationId = await defaultOrganizationId(tx);
    // The login may already be a handle owned by someone else (renamed GitHub account).
    const handle = (await handleIsFree(tx, profile.login))
      ? profile.login
      : `${profile.login}-${providerUserId}`;
    const [created] = await tx
      .insert(user)
      .values({
        organizationId,
        handle,
        displayName: profile.name?.trim() || profile.login,
        avatarUrl: profile.avatar_url ?? null,
      })
      .returning();
    await tx.insert(identity).values({
      organizationId,
      userId: created.id,
      provider: "github",
      providerUserId,
    });
    return { user: created, outcome: "created" as const };
  });
}

/** Name of every personal project; only its owner ever sees it. */
export const PERSONAL_PROJECT_NAME = "Pessoal";

/** Slug candidates for a personal project: the handle as a project slug, then numbered variants. */
function personalSlugs(handle: string): string[] {
  let base = handle.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]/.test(base)) base = `P${base}`;
  base = base.slice(0, 18).padEnd(2, "X");
  return [base, ...Array.from({ length: 98 }, (_, i) => `${base}${i + 2}`)];
}

/**
 * Creates the user's personal project (they are its lead) when they are an org member and have none.
 * Idempotent. Returns the project id, or null when the user is not an org member.
 */
export async function ensurePersonalProject(db: Db, u: Pick<User, "id" | "handle">): Promise<string | null> {
  const [membership] = await db
    .select({ organizationId: orgMember.organizationId })
    .from(orgMember)
    .where(eq(orgMember.userId, u.id))
    .orderBy(asc(orgMember.createdAt))
    .limit(1);
  if (!membership) return null;
  const organizationId = membership.organizationId;

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.organizationId, organizationId), eq(project.personalOwnerId, u.id)));
    if (existing) return existing.id;

    const taken = new Set(
      (
        await tx
          .select({ slug: sql<string>`upper(${project.slug})` })
          .from(project)
          .where(eq(project.organizationId, organizationId))
      ).map((r) => r.slug),
    );
    const slug = personalSlugs(u.handle).find((s) => !taken.has(s));
    if (!slug) throw new Error(`No free slug for the personal project of ${u.handle}.`);

    const [created] = await tx
      .insert(project)
      .values({ organizationId, slug, name: PERSONAL_PROJECT_NAME, personalOwnerId: u.id })
      .onConflictDoNothing()
      .returning({ id: project.id });
    if (!created) {
      // A concurrent login created it first.
      const [row] = await tx
        .select({ id: project.id })
        .from(project)
        .where(and(eq(project.organizationId, organizationId), eq(project.personalOwnerId, u.id)));
      if (!row) throw new Error(`Could not create the personal project of ${u.handle}.`);
      return row.id;
    }
    await tx
      .insert(projectMember)
      .values({ organizationId, projectId: created.id, userId: u.id, role: "lead" })
      .onConflictDoNothing();
    return created.id;
  });
}
