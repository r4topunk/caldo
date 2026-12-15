/**
 * Seed core: one organization, its projects, and the first admin (org admin and lead of every
 * seeded project). Idempotent: safe to run any number of times. The values come from a config
 * file (`seed.json`, see `seed.example.json`); the CLI entry point is scripts/seed.ts (`pnpm db:seed`).
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./types";
import { organization, orgMember, project, projectMember, user } from "./schema";

export const SeedConfig = z.object({
  organization: z.object({
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lower case letters, digits and dashes"),
    name: z.string().min(1),
    /** IANA time zone; days, check-ins and stale rules follow it. */
    timezone: z.string().min(1),
  }),
  /** The first admin. `handle` is their GitHub login: the first GitHub sign-in attaches to it. */
  admin: z.object({ handle: z.string().min(1), displayName: z.string().min(1) }),
  /** Upper case slugs: they prefix card refs (ACME-42). */
  projects: z
    .array(z.object({ slug: z.string().regex(/^[A-Z][A-Z0-9]{1,19}$/, "2 to 20 upper case letters and digits"), name: z.string().min(1) }))
    .min(1),
});
export type SeedConfig = z.infer<typeof SeedConfig>;

/**
 * No GitHub identity row is created: the first GitHub login attaches to the seeded
 * user by handle (see findOrCreateGithubUser).
 */
export async function seed(db: Db, config: SeedConfig): Promise<void> {
  const { organization: org0, admin: admin0, projects: seeded } = SeedConfig.parse(config);
  await db.transaction(async (tx) => {
    await tx.insert(organization).values(org0).onConflictDoNothing();
    const [org] = await tx.select().from(organization).where(eq(organization.slug, org0.slug));
    if (!org) throw new Error("Seed failed: organization not found after insert.");

    await tx
      .insert(user)
      .values({ organizationId: org.id, ...admin0 })
      .onConflictDoNothing();
    const [admin] = await tx.select().from(user).where(eq(user.handle, admin0.handle));
    if (!admin) throw new Error("Seed failed: admin user not found after insert.");

    await tx
      .insert(orgMember)
      .values({ organizationId: org.id, userId: admin.id, role: "admin" })
      .onConflictDoNothing();

    await tx
      .insert(project)
      .values(seeded.map((p) => ({ organizationId: org.id, ...p })))
      .onConflictDoNothing();

    const projects = await tx.select().from(project).where(eq(project.organizationId, org.id));
    const wanted = new Set<string>(seeded.map((p) => p.slug));
    await tx
      .insert(projectMember)
      .values(
        projects
          .filter((p) => wanted.has(p.slug))
          .map((p) => ({
            organizationId: org.id,
            projectId: p.id,
            userId: admin.id,
            role: "lead" as const,
          })),
      )
      .onConflictDoNothing();
  });
}
