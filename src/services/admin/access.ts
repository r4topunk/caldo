/** Authorization shared by the Administração services. */
import { authorize } from "@/domain/can";
import { notFound } from "@/domain/errors";
import { type Access, type Ctx, loadAccess } from "../context";

/** Org admins pass (`manage_org`); anyone else gets `not_found`, as for a project they cannot see. */
export async function requireOrgAdmin(ctx: Ctx): Promise<Access> {
  const access = await loadAccess(ctx);
  try {
    authorize(access.actor, "manage_org", { projectRole: null });
  } catch {
    throw notFound("Page not found.");
  }
  return access;
}
