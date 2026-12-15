/**
 * Agent members follow the spec's authorization matrix like people: for every cell, an agent with
 * the column's roles (loaded from the database by loadAccess, as every service does) gets the same
 * can() answer as the matrix. One test per cell.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { projectMember, user } from "@/db/schema";
import { ACTIONS, can } from "@/domain/can";
import { MATRIX, MATRIX_ROLES, type MatrixRole } from "@/domain/can-matrix";
import { type CardPeople, loadAccess, resourceFor } from "../context";
import { createWorld, type World } from "../testing";
import { createAgent } from "./agents";

let w: World;
/** Agent user id per matrix column. */
const agents = {} as Record<MatrixRole, string>;

const PROJECT_ROLE: Record<MatrixRole, "viewer" | "member" | "lead" | null> = {
  viewer: "viewer",
  member: "member",
  owner: "viewer",
  co_owner: "viewer",
  requester: "viewer",
  lead: "lead",
  admin: null,
};

function cardFor(role: MatrixRole, agentId: string): CardPeople {
  return {
    ownerId: role === "owner" ? agentId : "someone-else",
    coOwnerIds: role === "co_owner" ? [agentId] : [],
    requesterId: role === "requester" ? agentId : "someone-else",
  };
}

beforeAll(async () => {
  w = await createWorld();
  const admin = w.ctx(w.users.admin, "web");
  for (const role of MATRIX_ROLES) {
    const handle = `bot-${role.replace("_", "-")}`;
    await createAgent(admin, { handle, display_name: handle, role: role === "admin" ? "admin" : "member" });
    const [row] = await w.db.select({ id: user.id }).from(user).where(eq(user.handle, handle));
    agents[role] = row.id;
    const projectRole = PROJECT_ROLE[role];
    if (projectRole) {
      await w.db
        .insert(projectMember)
        .values({ organizationId: w.orgId, projectId: w.projects.solar, userId: row.id, role: projectRole });
    }
  }
});

const cells = ACTIONS.flatMap((action) =>
  MATRIX_ROLES.map((role) => ({ action, role, expected: MATRIX[action][role] })),
);

describe("can() matrix for agent members", () => {
  it.each(cells)("agent: $action × $role → $expected", async ({ action, role, expected }) => {
    const id = agents[role];
    const access = await loadAccess(w.ctx(id));
    const resource = { ...resourceFor(access, w.projects.solar, cardFor(role, id)), ownerIsProjectMember: true };
    expect(can(access.actor, action, resource)).toBe(expected);
  });
});
