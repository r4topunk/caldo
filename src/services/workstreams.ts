/**
 * Workstreams ("frentes") as cards and read screens use them: resolve what a person or agent
 * typed, list a project's active ones, name them by id. Administração writes live in
 * ./admin/workstreams.ts.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { WorkstreamRef } from "@/contracts";
import { workstream, type Workstream } from "@/db/schema";
import type { Db } from "@/db/types";
import { invalidValue, notFound } from "@/domain/errors";
import { workstreamSlug } from "@/domain/workstream";

export const toWorkstreamRef = (w: Pick<Workstream, "slug" | "name">): WorkstreamRef => ({
  slug: w.slug,
  name: w.name,
});

/** The project's active workstreams, by name. */
export async function activeWorkstreams(db: Db, projectId: string): Promise<WorkstreamRef[]> {
  const rows = await db
    .select()
    .from(workstream)
    .where(and(eq(workstream.projectId, projectId), isNull(workstream.archivedAt)))
    .orderBy(asc(workstream.name));
  return rows.map(toWorkstreamRef);
}

/** The workstream of the project named by slug or name (archived included), or null. */
export async function findWorkstream(db: Db, projectId: string, value: string): Promise<Workstream | null> {
  const slug = workstreamSlug(value);
  if (!slug) return null;
  const [row] = await db
    .select()
    .from(workstream)
    .where(and(eq(workstream.projectId, projectId), eq(workstream.slug, slug)));
  return row ?? null;
}

/** For a filter: the workstream, or `not_found`. */
export async function requireWorkstream(db: Db, projectId: string, value: string): Promise<Workstream> {
  const row = await findWorkstream(db, projectId, value);
  if (!row) throw notFound(`Workstream not found: ${value}.`);
  return row;
}

/**
 * For a card write: an active workstream of the card's project. Anything else is `invalid_value`
 * with the valid choices, so the agent can ask the person.
 */
export async function workstreamForCard(db: Db, projectId: string, value: string): Promise<Workstream> {
  const row = await findWorkstream(db, projectId, value);
  if (row && row.archivedAt === null) return row;
  const active = await activeWorkstreams(db, projectId);
  const choices =
    active.length > 0 ? `Workstreams of the project: ${active.map((w) => w.slug).join(", ")}.` : "The project has no workstreams.";
  const what = row ? `Workstream archived: ${row.name}.` : `Workstream not found: ${value}.`;
  throw invalidValue(`${what} ${choices}`);
}

/** Workstream id -> slug and name. */
export async function workstreamsById(
  db: Db,
  ids: (string | null | undefined)[],
): Promise<Map<string, WorkstreamRef>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await db.select().from(workstream).where(inArray(workstream.id, wanted));
  return new Map(rows.map((w) => [w.id, toWorkstreamRef(w)]));
}
