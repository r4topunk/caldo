/**
 * The one authorization function (spec "Authorization", P5). Pure: services load the actor's
 * org role, project membership and the card's owner/co-owners/requester, then ask `can()`.
 *
 * Effective role = highest of: org admin, project lead, card owner/co-owner/requester, project member,
 * project viewer. No access to the project means `not_found`, never `forbidden`.
 *
 * A personal project belongs to one person: they act on it as a card owner (every card action, no
 * member or org management) and nobody else has any access to it, org admins included.
 */
import { forbidden, notFound } from "./errors";

export type OrgRole = "admin" | "member";
export type ProjectRole = "lead" | "member" | "viewer";

/** Effective roles, lowest to highest. */
export const ROLES = ["viewer", "member", "owner", "lead", "admin"] as const;
export type Role = (typeof ROLES)[number];

/** Who is asking. `orgRole` is null when the user is not a member of the organization. */
export type Actor = {
  userId: string;
  orgRole: OrgRole | null;
};

export type Resource = {
  /** The actor's membership in the project, null when not a member. */
  projectRole: ProjectRole | null;
  /** The card acted on, when the action targets one. */
  card?: { ownerId: string | null; coOwnerIds: readonly string[]; requesterId: string | null };
  /** `create_card` only: whether the chosen owner is a member of the project. */
  ownerIsProjectMember?: boolean;
  /** Owner of the project when it is a personal project; null or absent for org projects. */
  personalOwnerId?: string | null;
};

export const ACTIONS = [
  /** Read cards, timeline and feed of the project. */
  "read",
  "create_card",
  /** Append an `update` event. */
  "log_update",
  "follow",
  "edit_fields",
  "change_status",
  "manage_subtasks",
  "manage_project_members",
  /** Create, rename and archive the project's workstreams ("frentes"). */
  "manage_workstreams",
  /**
   * Create, edit and close the project's objectives. A project-level action: owning or requesting a
   * card does not count, only the project role (spec "Objectives").
   */
  "manage_objectives",
  /** Manage the organization, its projects, run cleanup. */
  "manage_org",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Minimum effective role per action: the matrix of the spec. */
export const MIN_ROLE: Record<Action, Role> = {
  read: "viewer",
  create_card: "member",
  log_update: "member",
  follow: "member",
  edit_fields: "owner",
  change_status: "owner",
  manage_subtasks: "owner",
  manage_project_members: "lead",
  manage_workstreams: "lead",
  manage_objectives: "member",
  manage_org: "admin",
};

const rank = (role: Role) => ROLES.indexOf(role);

/** Highest applicable role, or null when the actor has no access to the project at all. */
export function effectiveRole(actor: Actor, resource: Resource): Role | null {
  // Someone outside the organization (never added, or removed) has no role, not even on their own cards.
  if (actor.orgRole === null) return null;
  if (resource.personalOwnerId) return resource.personalOwnerId === actor.userId ? "owner" : null;
  if (actor.orgRole === "admin") return "admin";
  if (resource.projectRole === "lead") return "lead";
  const card = resource.card;
  if (card && (isResponsible(card, actor.userId) || card.requesterId === actor.userId)) {
    return "owner";
  }
  if (resource.projectRole === "member") return "member";
  if (resource.projectRole === "viewer") return "viewer";
  return null;
}

/** Actions decided on the project alone: a card in the resource is ignored. */
const PROJECT_LEVEL: ReadonlySet<Action> = new Set(["manage_objectives"]);

/** Whether the person does the card's work: its owner or one of its co-owners. */
export function isResponsible(
  card: { ownerId: string | null; coOwnerIds: readonly string[] },
  userId: string,
): boolean {
  return card.ownerId === userId || card.coOwnerIds.includes(userId);
}

export function can(actor: Actor, action: Action, resource: Resource): boolean {
  const role = effectiveRole(actor, PROJECT_LEVEL.has(action) ? { ...resource, card: undefined } : resource);
  if (role === null) return false;
  if (rank(role) < rank(MIN_ROLE[action])) return false;
  if (action === "create_card" && resource.ownerIsProjectMember !== true) return false;
  return true;
}

export type AccessDecision = "allowed" | "no_access" | "forbidden";

/** Like `can()`, but tells "no access to the project" (answer `not_found`) from "forbidden". */
export function decide(actor: Actor, action: Action, resource: Resource): AccessDecision {
  if (effectiveRole(actor, resource) === null) return "no_access";
  return can(actor, action, resource) ? "allowed" : "forbidden";
}

/** Throws `not_found` when the actor cannot see the project, `forbidden` when the role is too low. */
export function authorize(actor: Actor, action: Action, resource: Resource): void {
  const decision = decide(actor, action, resource);
  if (decision === "allowed") return;
  if (decision === "no_access") throw notFound("Project or card not found.");
  if (
    action === "create_card" &&
    resource.ownerIsProjectMember !== true &&
    rank(effectiveRole(actor, resource) as Role) >= rank(MIN_ROLE.create_card)
  ) {
    throw forbidden("The card owner must be a member of the project.");
  }
  throw forbidden("You do not have permission for this action in this project.");
}

/** What the project directory and "entrar" need to know about a project. */
export type DirectoryProject = {
  /** The actor's membership, null when not a member. */
  projectRole: ProjectRole | null;
  private: boolean;
  archived: boolean;
  personalOwnerId: string | null;
};

/**
 * Whether the project shows in the actor's project directory: an open project to every org member,
 * a private one to its members and org admins. Archived and personal projects are never listed.
 */
export function canSeeInDirectory(actor: Actor, p: DirectoryProject): boolean {
  if (actor.orgRole === null || p.archived || p.personalOwnerId) return false;
  return !p.private || p.projectRole !== null || actor.orgRole === "admin";
}

/**
 * Whether the actor can join the project alone (as a member): any org member on an open project, an
 * org admin on any listed project. Joining a private project otherwise goes through its lead.
 */
export function canJoinProject(actor: Actor, p: DirectoryProject): boolean {
  if (!canSeeInDirectory(actor, p) || p.projectRole !== null) return false;
  return !p.private || actor.orgRole === "admin";
}
