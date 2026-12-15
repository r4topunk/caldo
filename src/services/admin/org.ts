/** Organization settings (A6): name, timezone, days until a card counts as stale. Org admins only. */
import { eq } from "drizzle-orm";
import type { OrgSettings, UpdateOrgInput } from "@/contracts/admin";
import { organization, type Organization } from "@/db/schema";
import { invalidValue, notFound } from "@/domain/errors";
import type { Ctx } from "../context";
import { requireOrgAdmin } from "./access";

/** Canonical IANA name of a time zone, or null when the runtime does not know it. */
export function canonicalTimezone(name: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function toSettings(o: Organization): OrgSettings {
  return { slug: o.slug, name: o.name, timezone: o.timezone, stale_days: o.staleDays };
}

async function load(ctx: Ctx, id: string): Promise<Organization> {
  const [row] = await ctx.db.select().from(organization).where(eq(organization.id, id));
  if (!row) throw notFound("Organization not found.");
  return row;
}

export async function getOrgSettings(ctx: Ctx): Promise<OrgSettings> {
  const access = await requireOrgAdmin(ctx);
  return toSettings(await load(ctx, access.org.id));
}

export async function updateOrg(ctx: Ctx, input: UpdateOrgInput): Promise<OrgSettings> {
  const access = await requireOrgAdmin(ctx);
  const patch: Partial<Pick<Organization, "name" | "timezone" | "staleDays">> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.timezone !== undefined) {
    const tz = canonicalTimezone(input.timezone);
    if (!tz) throw invalidValue(`Unknown time zone: ${input.timezone}. Use an IANA name, such as America/Sao_Paulo.`);
    patch.timezone = tz;
  }
  if (input.stale_days !== undefined) patch.staleDays = input.stale_days;
  if (Object.keys(patch).length === 0) return toSettings(await load(ctx, access.org.id));
  const [row] = await ctx.db.update(organization).set(patch).where(eq(organization.id, access.org.id)).returning();
  return toSettings(row);
}
