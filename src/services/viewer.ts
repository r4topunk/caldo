/** The signed-in person and their organization, as the app shell shows them (nav). */
import { eq } from "drizzle-orm";
import { organization, user } from "@/db/schema";
import { notFound } from "@/domain/errors";
import { type Ctx, type Person, toPerson } from "./context";

export type Viewer = { person: Person; organization: { slug: string; name: string } };

export async function getViewer(ctx: Ctx): Promise<Viewer> {
  const [row] = await ctx.db
    .select({ user, org: { slug: organization.slug, name: organization.name } })
    .from(user)
    .innerJoin(organization, eq(organization.id, user.organizationId))
    .where(eq(user.id, ctx.actor.userId));
  if (!row || row.user.organizationId !== ctx.actor.organizationId) {
    throw notFound("Person not found.");
  }
  return { person: toPerson(row.user), organization: row.org };
}
