"use server";

import { refresh } from "next/cache";
import type { z } from "zod";
import { requireUser } from "@/app/_lib/session";
import {
  AddPersonInput,
  CreateAgentInput,
  CreateAgentTokenInput,
  RevokeAgentTokenInput,
  CreateProjectInput,
  CreateWorkstreamInput,
  parseInput,
  RemovePersonInput,
  RemoveProjectMemberInput,
  SetOrgRoleInput,
  SetProjectMemberInput,
  UpdateOrgInput,
  UpdateProjectInput,
  UpdateWorkstreamInput,
} from "@/contracts";
import { adminWords } from "@/components/admin/words";
import { isCaldoError } from "@/domain/errors";
import { getLocale } from "@/i18n/server";
import type { CreateTokenState } from "@/app/(app)/settings/agents/actions";
import { messages } from "@/i18n/messages";
import { appOrigin } from "@/server/auth/config";
import {
  addPerson,
  createAgent,
  createAgentToken,
  revokeAgentToken,
  createProject,
  createWorkstream,
  removePerson,
  removeProjectMember,
  setOrgRole,
  setProjectMember,
  updateOrg,
  updateProject,
  updateWorkstream,
} from "@/services/admin";
import type { Ctx } from "@/services/context";

/** Result of an Administração form: the domain error message is shown next to the form. */
export type AdminActionState = { status: "idle" } | { status: "error"; message: string } | { status: "ok"; at: number };

function text(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Parses with the shared contract, calls the service, refreshes the page; domain errors become state. */
async function run<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  service: (ctx: Ctx, input: z.infer<S>) => Promise<unknown>,
): Promise<AdminActionState> {
  const { ctx } = await requireUser();
  try {
    await service(ctx, parseInput(schema, raw));
  } catch (e) {
    if (!isCaldoError(e)) throw e;
    // Field names in the viewer's language; other domain messages are English (shared with MCP).
    const w = adminWords(await getLocale());
    if (e.code === "missing_fields" && e.missing?.length) {
      return { status: "error", message: w.fill(e.missing.map((f) => w.fields[f] ?? f)) };
    }
    if (e.code === "invalid_value" && e.message.startsWith("Invalid value in: ")) {
      const fields = e.message.slice("Invalid value in: ".length).split(", ");
      return { status: "error", message: w.check(fields.map((f) => w.fields[f.split(".")[0]] ?? f)) };
    }
    return { status: "error", message: e.message };
  }
  refresh();
  return { status: "ok", at: Date.now() };
}

// ---------------------------------------------------------------- people

export async function addPersonAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const projects = form.getAll("projects").filter((v): v is string => typeof v === "string" && v !== "");
  return run(AddPersonInput, { handle: text(form, "handle"), projects }, addPerson);
}

export async function setOrgRoleAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(SetOrgRoleInput, { handle: text(form, "handle"), role: text(form, "role") }, setOrgRole);
}

export async function removePersonAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(RemovePersonInput, { handle: text(form, "handle") }, removePerson);
}

// ---------------------------------------------------------------- agent members

export async function createAgentAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const projects = form.getAll("projects").filter((v): v is string => typeof v === "string" && v !== "");
  return run(
    CreateAgentInput,
    {
      handle: text(form, "handle"),
      display_name: text(form, "display_name"),
      avatar_url: text(form, "avatar_url"),
      role: text(form, "role"),
      projects,
    },
    createAgent,
  );
}

/** Issues a token for an agent member, same service as POST /api/v1/admin/agents/:handle/tokens. Shown once. */
export async function createAgentTokenAction(_prev: CreateTokenState, form: FormData): Promise<CreateTokenState> {
  const { ctx } = await requireUser();
  try {
    const input = parseInput(CreateAgentTokenInput, {
      handle: text(form, "handle"),
      name: text(form, "name"),
      client_label: text(form, "client_label"),
    });
    const { token, secret } = await createAgentToken(ctx, input);
    refresh();
    return { status: "created", name: token.name, secret, mcpUrl: `${appOrigin()}/mcp` };
  } catch (e) {
    if (!isCaldoError(e)) throw e;
    const t = messages(await getLocale()).tokens;
    const missing = e.missing?.length
      ? t.fill(e.missing.map((f) => (f === "name" ? t.fieldName : t.fieldClient)))
      : null;
    return { status: "error", message: missing ?? e.message };
  }
}

export async function revokeAgentTokenAction(form: FormData): Promise<void> {
  const { ctx } = await requireUser();
  await revokeAgentToken(ctx, parseInput(RevokeAgentTokenInput, { handle: form.get("handle"), id: form.get("id") }));
  refresh();
}

// ---------------------------------------------------------------- projects

export async function createProjectAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(CreateProjectInput, { slug: text(form, "slug"), name: text(form, "name") }, createProject);
}

/** Project settings form: name, slug (while there are no cards) and icon; an empty icon removes it. */
export async function updateProjectAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const raw: Record<string, unknown> = { slug: text(form, "slug"), name: text(form, "name") };
  const newSlug = text(form, "new_slug");
  if (newSlug !== undefined) raw.new_slug = newSlug;
  if (form.has("icon_url")) raw.icon_url = text(form, "icon_url") ?? null;
  return run(UpdateProjectInput, raw, updateProject);
}

export async function setArchivedAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(
    UpdateProjectInput,
    { slug: text(form, "slug"), archived: text(form, "archived") === "true" },
    updateProject,
  );
}

/** Private projects are listed only to their members; open ones to the whole organization. */
export async function setPrivateAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(
    UpdateProjectInput,
    { slug: text(form, "slug"), private: text(form, "private") === "true" },
    updateProject,
  );
}

export async function setProjectMemberAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(
    SetProjectMemberInput,
    { slug: text(form, "slug"), handle: text(form, "handle"), role: text(form, "role") },
    setProjectMember,
  );
}

export async function removeProjectMemberAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(RemoveProjectMemberInput, { slug: text(form, "slug"), handle: text(form, "handle") }, removeProjectMember);
}

// ---------------------------------------------------------------- workstreams

export async function createWorkstreamAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(CreateWorkstreamInput, { slug: text(form, "slug"), name: text(form, "name") }, createWorkstream);
}

export async function renameWorkstreamAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(
    UpdateWorkstreamInput,
    { slug: text(form, "slug"), workstream: text(form, "workstream"), name: text(form, "name") },
    updateWorkstream,
  );
}

export async function setWorkstreamArchivedAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(
    UpdateWorkstreamInput,
    { slug: text(form, "slug"), workstream: text(form, "workstream"), archived: text(form, "archived") === "true" },
    updateWorkstream,
  );
}

// ---------------------------------------------------------------- organization

export async function updateOrgAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  return run(
    UpdateOrgInput,
    { name: text(form, "name"), timezone: text(form, "timezone"), stale_days: text(form, "stale_days") },
    updateOrg,
  );
}
