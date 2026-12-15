/**
 * Workstreams ("frentes") of a project, from Administração. Project leads and org admins create,
 * rename and archive them (`manage_workstreams`). Cards keep their workstream when it is archived;
 * an archived one just stops being offered for new writes.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  AdminWorkstream,
  CreateWorkstreamInput,
  ListWorkstreamsInput,
  ListWorkstreamsOutput,
  UpdateWorkstreamInput,
} from "@/contracts/admin";
import { card, workstream, type Project, type Workstream } from "@/db/schema";
import { authorize } from "@/domain/can";
import { invalidValue, notFound } from "@/domain/errors";
import { OPEN_STATUSES } from "@/domain/open-card";
import { workstreamSlug } from "@/domain/workstream";
import { type Ctx, findProject, loadAccess, nowOf, resourceFor } from "../context";

async function managedProject(ctx: Ctx, slug: string): Promise<Project> {
  const access = await loadAccess(ctx);
  const p = await findProject(ctx, slug);
  authorize(access.actor, "manage_workstreams", resourceFor(access, p.id));
  return p;
}

export async function listWorkstreams(ctx: Ctx, input: ListWorkstreamsInput): Promise<ListWorkstreamsOutput> {
  const p = await managedProject(ctx, input.slug);
  const rows = await ctx.db
    .select()
    .from(workstream)
    .where(eq(workstream.projectId, p.id))
    .orderBy(sql`${workstream.archivedAt} is not null`, asc(workstream.name));
  const open =
    rows.length === 0
      ? []
      : await ctx.db
          .select({ id: card.workstreamId, n: sql<number>`count(*)`.mapWith(Number) })
          .from(card)
          .where(
            and(
              inArray(
                card.workstreamId,
                rows.map((w) => w.id),
              ),
              inArray(card.status, [...OPEN_STATUSES]),
            ),
          )
          .groupBy(card.workstreamId);
  const openBy = new Map(open.map((o) => [o.id, o.n]));
  const toAdmin = (w: Workstream): AdminWorkstream => ({
    slug: w.slug,
    name: w.name,
    archived: w.archivedAt !== null,
    open_count: openBy.get(w.id) ?? 0,
  });
  return { workstreams: rows.map(toAdmin) };
}

/** The slug a name gets, checked: not empty, not taken by another workstream of the project. */
async function slugFor(ctx: Ctx, projectId: string, name: string, exceptId?: string): Promise<string> {
  const slug = workstreamSlug(name);
  if (!slug) throw invalidValue("The workstream name needs at least one letter or digit.");
  const [taken] = await ctx.db
    .select({ id: workstream.id, name: workstream.name })
    .from(workstream)
    .where(and(eq(workstream.projectId, projectId), eq(workstream.slug, slug)));
  if (taken && taken.id !== exceptId) throw invalidValue(`The workstream ${taken.name} already exists in this project.`);
  return slug;
}

export async function createWorkstream(ctx: Ctx, input: CreateWorkstreamInput): Promise<ListWorkstreamsOutput> {
  const p = await managedProject(ctx, input.slug);
  const slug = await slugFor(ctx, p.id, input.name);
  await ctx.db
    .insert(workstream)
    .values({ organizationId: p.organizationId, projectId: p.id, slug, name: input.name, createdAt: nowOf(ctx) });
  return listWorkstreams(ctx, { slug: p.slug });
}

/** Rename (the slug follows the name), archive or unarchive. */
export async function updateWorkstream(ctx: Ctx, input: UpdateWorkstreamInput): Promise<ListWorkstreamsOutput> {
  const p = await managedProject(ctx, input.slug);
  const [current] = await ctx.db
    .select()
    .from(workstream)
    .where(and(eq(workstream.projectId, p.id), eq(workstream.slug, input.workstream)));
  if (!current) throw notFound(`Workstream not found: ${input.workstream}.`);
  const patch: Partial<Pick<Workstream, "name" | "slug" | "archivedAt">> = {};
  if (input.name !== undefined && input.name !== current.name) {
    patch.name = input.name;
    patch.slug = await slugFor(ctx, p.id, input.name, current.id);
  }
  if (input.archived !== undefined && input.archived !== (current.archivedAt !== null)) {
    patch.archivedAt = input.archived ? nowOf(ctx) : null;
  }
  if (Object.keys(patch).length > 0) {
    await ctx.db.update(workstream).set(patch).where(eq(workstream.id, current.id));
  }
  return listWorkstreams(ctx, { slug: p.slug });
}
