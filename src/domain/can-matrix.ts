/**
 * The spec's authorization matrix ("Authorization"), cell by cell. Test data only: can.test.ts checks
 * can() against it, and services/admin/agent-matrix.test.ts checks that an agent member gets the same
 * answers as a person with the same roles. Not imported by runtime code.
 */
import type { Action } from "./can";

export type MatrixRole = "viewer" | "member" | "owner" | "co_owner" | "requester" | "lead" | "admin";

export const MATRIX_ROLES: readonly MatrixRole[] = ["viewer", "member", "owner", "co_owner", "requester", "lead", "admin"];

const Y = true;
const N = false;

/** The spec's authorization matrix, cell by cell. */
export const MATRIX: Record<Action, Record<MatrixRole, boolean>> = {
  read: { viewer: Y, member: Y, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  create_card: { viewer: N, member: Y, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  log_update: { viewer: N, member: Y, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  follow: { viewer: N, member: Y, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  edit_fields: { viewer: N, member: N, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  change_status: { viewer: N, member: N, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  manage_subtasks: { viewer: N, member: N, owner: Y, co_owner: Y, requester: Y, lead: Y, admin: Y },
  manage_project_members: { viewer: N, member: N, owner: N, co_owner: N, requester: N, lead: Y, admin: Y },
  manage_workstreams: { viewer: N, member: N, owner: N, co_owner: N, requester: N, lead: Y, admin: Y },
  manage_objectives: { viewer: N, member: Y, owner: N, co_owner: N, requester: N, lead: Y, admin: Y },
  manage_org: { viewer: N, member: N, owner: N, co_owner: N, requester: N, lead: N, admin: Y },
};

