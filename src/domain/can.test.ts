import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  type Action,
  type Actor,
  authorize,
  can,
  canJoinProject,
  canSeeInDirectory,
  decide,
  type DirectoryProject,
  effectiveRole,
  type Resource,
} from "./can";
import { MATRIX, type MatrixRole } from "./can-matrix";
import { CaldoError } from "./errors";


const ME = "user-me";
const otherCard = { ownerId: "user-a", coOwnerIds: [], requesterId: "user-b" };

/** One fixture per column of the spec matrix. Owner and requester sit on a viewer membership. */
const fixtures: Record<MatrixRole, { actor: Actor; resource: Resource; role: string }> = {
  viewer: {
    actor: { userId: ME, orgRole: "member" },
    resource: { projectRole: "viewer", card: otherCard, ownerIsProjectMember: true },
    role: "viewer",
  },
  member: {
    actor: { userId: ME, orgRole: "member" },
    resource: { projectRole: "member", card: otherCard, ownerIsProjectMember: true },
    role: "member",
  },
  owner: {
    actor: { userId: ME, orgRole: "member" },
    resource: {
      projectRole: "viewer",
      card: { ownerId: ME, coOwnerIds: [], requesterId: "user-b" },
      ownerIsProjectMember: true,
    },
    role: "owner",
  },
  co_owner: {
    actor: { userId: ME, orgRole: "member" },
    resource: {
      projectRole: "viewer",
      card: { ownerId: "user-a", coOwnerIds: [ME], requesterId: "user-b" },
      ownerIsProjectMember: true,
    },
    role: "owner",
  },
  requester: {
    actor: { userId: ME, orgRole: "member" },
    resource: {
      projectRole: "viewer",
      card: { ownerId: "user-a", coOwnerIds: [], requesterId: ME },
      ownerIsProjectMember: true,
    },
    role: "owner",
  },
  lead: {
    actor: { userId: ME, orgRole: "member" },
    resource: { projectRole: "lead", card: otherCard, ownerIsProjectMember: true },
    role: "lead",
  },
  admin: {
    actor: { userId: ME, orgRole: "admin" },
    resource: { projectRole: null, card: otherCard, ownerIsProjectMember: true },
    role: "admin",
  },
};

const Y = true;
const N = false;

const cells = ACTIONS.flatMap((action) =>
  (Object.keys(fixtures) as MatrixRole[]).map((role) => ({
    action,
    role,
    expected: MATRIX[action][role],
  })),
);

describe("can() matrix", () => {
  it("covers every action", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...ACTIONS].sort());
  });

  it.each(cells)("$action × $role → $expected", ({ action, role, expected }) => {
    const { actor, resource } = fixtures[role];
    expect(can(actor, action, resource)).toBe(expected);
    expect(decide(actor, action, resource)).toBe(expected ? "allowed" : "forbidden");
  });
});

describe("effectiveRole", () => {
  it.each(Object.entries(fixtures))("%s", (_, { actor, resource, role }) => {
    expect(effectiveRole(actor, resource)).toBe(role);
  });

  it("takes the highest role: lead beats owner", () => {
    expect(
      effectiveRole(
        { userId: ME, orgRole: "member" },
        { projectRole: "lead", card: { ownerId: ME, coOwnerIds: [], requesterId: ME } },
      ),
    ).toBe("lead");
  });

  it("takes the highest role: owner beats member", () => {
    expect(
      effectiveRole(
        { userId: ME, orgRole: "member" },
        { projectRole: "member", card: { ownerId: ME, coOwnerIds: [], requesterId: "x" } },
      ),
    ).toBe("owner");
  });

  it("org admin wins without project membership", () => {
    expect(effectiveRole({ userId: ME, orgRole: "admin" }, { projectRole: null })).toBe("admin");
  });
});

describe("no access to the project", () => {
  const actor: Actor = { userId: ME, orgRole: "member" };
  const resource: Resource = { projectRole: null, card: otherCard, ownerIsProjectMember: true };

  it.each([...ACTIONS])("%s → no access, not_found", (action) => {
    expect(can(actor, action, resource)).toBe(false);
    expect(decide(actor, action, resource)).toBe("no_access");
    expect(() => authorize(actor, action, resource)).toThrow(
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("not an org member at all is also no access", () => {
    expect(decide({ userId: ME, orgRole: null }, "read", { projectRole: null })).toBe("no_access");
  });

  it.each([...ACTIONS])("%s on their own card, outside the organization → no access", (action) => {
    const actor: Actor = { userId: ME, orgRole: null };
    const r: Resource = { projectRole: "member", card: { ownerId: ME, coOwnerIds: [], requesterId: ME }, ownerIsProjectMember: true };
    expect(effectiveRole(actor, r)).toBeNull();
    expect(decide(actor, action, r)).toBe("no_access");
  });
});

describe("authorize", () => {
  it("passes when allowed", () => {
    const { actor, resource } = fixtures.member;
    expect(() => authorize(actor, "log_update", resource)).not.toThrow();
  });

  it("throws forbidden when the role is too low", () => {
    const { actor, resource } = fixtures.viewer;
    let error: unknown;
    try {
      authorize(actor, "log_update", resource);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(CaldoError);
    expect((error as CaldoError).code).toBe("forbidden");
  });
});

describe("create_card requires the chosen owner to be a project member", () => {
  it.each(["member", "owner", "requester", "lead", "admin"] as const)(
    "%s with an owner outside the project → forbidden",
    (role) => {
      const { actor, resource } = fixtures[role];
      const r = { ...resource, ownerIsProjectMember: false };
      expect(can(actor, "create_card", r)).toBe(false);
      expect(decide(actor, "create_card", r)).toBe("forbidden");
      expect(() => authorize(actor, "create_card", r)).toThrow(
        "The card owner must be a member of the project.",
      );
    },
  );

  it("missing flag counts as not a member", () => {
    const { actor } = fixtures.member;
    expect(can(actor, "create_card", { projectRole: "member" })).toBe(false);
  });
});

describe("personal project", () => {
  const OTHER = "user-other";
  const personal = (ownerId: string, card = { ownerId, coOwnerIds: [], requesterId: ownerId }): Resource => ({
    projectRole: "lead",
    card,
    ownerIsProjectMember: true,
    personalOwnerId: ownerId,
  });

  /** What the owner may do on their own personal project: every card action, no management. */
  const OWNER: Record<Action, boolean> = {
    read: Y,
    create_card: Y,
    log_update: Y,
    follow: Y,
    edit_fields: Y,
    change_status: Y,
    manage_subtasks: Y,
    manage_project_members: N,
    manage_workstreams: N,
    manage_objectives: Y,
    manage_org: N,
  };

  it.each([...ACTIONS])("owner × %s", (action) => {
    for (const orgRole of ["member", "admin"] as const) {
      const actor: Actor = { userId: ME, orgRole };
      expect(effectiveRole(actor, personal(ME))).toBe("owner");
      expect(decide(actor, action, personal(ME))).toBe(OWNER[action] ? "allowed" : "forbidden");
    }
  });

  it.each([...ACTIONS])("org admin, not the owner × %s → no access", (action) => {
    const actor: Actor = { userId: ME, orgRole: "admin" };
    expect(effectiveRole(actor, personal(OTHER))).toBeNull();
    expect(decide(actor, action, personal(OTHER))).toBe("no_access");
  });

  it.each([...ACTIONS])("member with a role and the card, not the owner × %s → no access", (action) => {
    const actor: Actor = { userId: ME, orgRole: "member" };
    const r = personal(OTHER, { ownerId: ME, coOwnerIds: [], requesterId: ME });
    expect(effectiveRole(actor, r)).toBeNull();
    expect(decide(actor, action, r)).toBe("no_access");
  });

  it("owner removed from the organization → no access", () => {
    expect(decide({ userId: ME, orgRole: null }, "read", personal(ME))).toBe("no_access");
  });
});

describe("project directory", () => {
  const member: Actor = { userId: ME, orgRole: "member" };
  const admin: Actor = { userId: ME, orgRole: "admin" };
  const outsider: Actor = { userId: ME, orgRole: null };
  const open: DirectoryProject = { projectRole: null, private: false, archived: false, personalOwnerId: null };
  const priv: DirectoryProject = { ...open, private: true };

  it.each([
    ["open, not a member", member, open, Y, Y],
    ["open, already a member", member, { ...open, projectRole: "member" as const }, Y, N],
    ["private, not a member", member, priv, N, N],
    ["private, member", member, { ...priv, projectRole: "viewer" as const }, Y, N],
    ["private, org admin", admin, priv, Y, Y],
    ["open, org admin", admin, open, Y, Y],
    ["archived", member, { ...open, archived: true }, N, N],
    ["archived, org admin", admin, { ...open, archived: true }, N, N],
    ["personal project of the actor", member, { ...open, personalOwnerId: ME }, N, N],
    ["personal project of someone else, org admin", admin, { ...open, personalOwnerId: "x" }, N, N],
    ["outside the organization", outsider, open, N, N],
  ])("%s → sees %s, joins %s", (_, actor, p, sees, joins) => {
    expect(canSeeInDirectory(actor, p)).toBe(sees);
    expect(canJoinProject(actor, p)).toBe(joins);
  });
});
