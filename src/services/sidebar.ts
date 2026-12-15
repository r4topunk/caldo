/**
 * Sidebar of the app shell (docs/ui/ds/app-v3.html, A1): one read for every page. Projects the
 * viewer reads with open counts, the attention count, the agent status line. Read-only.
 */
import { and, asc, count, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { card, project } from "@/db/schema";
import type { SidebarResponse } from "@/contracts";
import { can } from "@/domain/can";
import { OPEN_STATUSES } from "@/domain/open-card";
import { getAttention } from "./attention";
import { latestAgentUse } from "./connections";
import { type Ctx, cardReadableSql, isOrgAdmin, loadAccess, resourceFor, toProjectRef } from "./context";
import { getViewer } from "./viewer";

export async function getSidebar(ctx: Ctx): Promise<SidebarResponse> {
  const viewer = await getViewer(ctx);
  const access = await loadAccess(ctx);
  const orgId = ctx.actor.organizationId;
  const admin = isOrgAdmin(access);

  // Projects the viewer reads as a whole (can() "read" on the project): every one for an org admin.
  const projects = (
    await ctx.db
      .select()
      .from(project)
      .where(and(eq(project.organizationId, orgId), isNull(project.archivedAt)))
      .orderBy(asc(sql`lower(${project.name})`))
  ).filter((p) => can(access.actor, "read", resourceFor(access, p.id)));

  const open = and(eq(card.organizationId, orgId), inArray(card.status, [...OPEN_STATUSES])) as SQL;
  const perProject =
    projects.length > 0
      ? await ctx.db
          .select({ projectId: card.projectId, n: count() })
          .from(card)
          .where(and(open, inArray(card.projectId, projects.map((p) => p.id))))
          .groupBy(card.projectId)
      : [];
  const openBy = new Map(perProject.map((r) => [r.projectId, Number(r.n)]));

  const [total] = await ctx.db
    .select({ n: count() })
    .from(card)
    .where(and(open, cardReadableSql(access)));

  const agent = await latestAgentUse(ctx);

  const attention = await getAttention(ctx);

  return {
    viewer: viewer.person,
    organization: viewer.organization,
    is_admin: admin,
    attention_count: attention.items.length,
    open_count: Number(total?.n ?? 0),
    projects: projects.map((p) => ({ ...toProjectRef(p), open_count: openBy.get(p.id) ?? 0 })),
    agent,
  };
}
