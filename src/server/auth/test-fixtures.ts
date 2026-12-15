/** Test fixtures for the auth services and routes (not a test file). */
import { organization, orgMember, user } from "@/db/schema";
import type { Db } from "@/db/types";

export async function seedOrgAndUser(db: Db, opts: { handle?: string; member?: boolean } = {}) {
  const [org] = await db.insert(organization).values({ slug: "solar", name: "SOLAR" }).returning();
  const [u] = await db
    .insert(user)
    .values({ organizationId: org.id, handle: opts.handle ?? "ralf", displayName: "ralf" })
    .returning();
  if (opts.member !== false) {
    await db.insert(orgMember).values({ organizationId: org.id, userId: u.id, role: "admin" });
  }
  return { org, user: u };
}
