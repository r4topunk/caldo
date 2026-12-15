import { describe, expect, it } from "vitest";
import { CaldoError } from "./errors";
import {
  type CardState,
  type Clock,
  planCreate,
  planStatusChange,
  STATUS_REQUIREMENTS,
  STATUSES,
  validateTitle,
} from "./status";

const TZ = "America/Sao_Paulo";
const NOW = new Date("2026-11-10T15:00:00.000Z"); // 12:00 in São Paulo, a Tuesday
const clock: Clock = { now: NOW, timezone: TZ };
const EARLIER = new Date("2026-11-01T12:00:00.000Z");

const blank: CardState = {
  status: "inbox",
  ownerId: null,
  doneWhen: null,
  waitingFor: null,
  recheckOn: null,
  evidence: null,
  size: null,
  startedAt: null,
  doneAt: null,
  discardedAt: null,
};

const owned: CardState = { ...blank, status: "todo", ownerId: "user-1" };

function caught(fn: () => unknown): CaldoError {
  try {
    fn();
  } catch (e) {
    if (e instanceof CaldoError) return e;
    throw e;
  }
  throw new Error("expected a CaldoError");
}

const fullFields = {
  doneWhen: "PR merged",
  waitingFor: "client answer",
  recheckOn: "2026-11-12",
  evidence: "https://github.com/x/y/pull/1",
  size: "small",
  reason: "duplicate",
};

describe("requirements table", () => {
  it("matches the spec", () => {
    expect(STATUS_REQUIREMENTS).toEqual({
      inbox: { required: [], serverSets: [] },
      todo: { required: ["owner"], serverSets: [] },
      doing: { required: ["owner", "done_when"], serverSets: ["started_at"] },
      waiting: { required: ["owner", "waiting_for", "recheck_on"], serverSets: [] },
      done: { required: ["owner", "evidence", "size"], serverSets: ["done_at"] },
      discarded: { required: ["reason"], serverSets: ["discarded_at"] },
    });
  });
});

describe("planStatusChange: each missing field", () => {
  const cases = STATUSES.flatMap((target) =>
    STATUS_REQUIREMENTS[target].required.map((field) => ({ target, field })),
  );

  it.each(cases)("$target without $field", ({ target, field }) => {
    // Card has an owner unless owner is the field under test; every other field is provided.
    const current = field === "owner" ? blank : owned;
    const fields: Record<string, string | undefined> = { ...fullFields };
    const key = {
      done_when: "doneWhen",
      waiting_for: "waitingFor",
      recheck_on: "recheckOn",
      evidence: "evidence",
      size: "size",
      reason: "reason",
      owner: "",
    }[field];
    if (key) fields[key] = undefined;
    const error = caught(() => planStatusChange(current, target, fields, clock));
    expect(error.code).toBe("missing_fields");
    expect(error.missing).toEqual([field]);
  });

  it("blank strings count as missing", () => {
    const error = caught(() =>
      planStatusChange(owned, "doing", { doneWhen: "   " }, clock),
    );
    expect(error.missing).toEqual(["done_when"]);
  });
});

describe("planStatusChange: all missing at once", () => {
  it("waiting lists owner, waiting_for and recheck_on with the English message", () => {
    const error = caught(() => planStatusChange(blank, "waiting", {}, clock));
    expect(error.toJSON()).toEqual({
      code: "missing_fields",
      message: "To move to waiting, missing: owner, waiting_for, recheck_on",
      missing: ["owner", "waiting_for", "recheck_on"],
    });
  });

  it("done lists owner, evidence and size", () => {
    const error = caught(() => planStatusChange(blank, "done", {}, clock));
    expect(error.missing).toEqual(["owner", "evidence", "size"]);
    expect(error.message).toBe("To move to done, missing: owner, evidence, size");
  });

  it("doing lists owner and done_when", () => {
    expect(caught(() => planStatusChange(blank, "doing", {}, clock)).missing).toEqual([
      "owner",
      "done_when",
    ]);
  });

  it("the spec's example message", () => {
    const error = caught(() =>
      planStatusChange(owned, "waiting", { waitingFor: "review" }, clock),
    );
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      code: "missing_fields",
      message: "To move to waiting, missing: recheck_on",
      missing: ["recheck_on"],
    });
  });
});

describe("planStatusChange: values already on the card satisfy requirements", () => {
  it("doing with done_when already set", () => {
    const plan = planStatusChange({ ...owned, doneWhen: "PR merged" }, "doing", {}, clock);
    expect(plan.patch.status).toBe("doing");
  });

  it("done with evidence and size already set", () => {
    const plan = planStatusChange(
      { ...owned, status: "doing", evidence: "link", size: "medium" },
      "done",
      {},
      clock,
    );
    expect(plan.patch.doneAt).toEqual(NOW);
  });
});

describe("planStatusChange: server-set values", () => {
  it("inbox needs nothing", () => {
    expect(planStatusChange(owned, "inbox", {}, clock).patch).toEqual({ status: "inbox" });
  });

  it("todo needs only an owner", () => {
    expect(planStatusChange({ ...owned, status: "inbox" }, "todo", {}, clock).patch).toEqual({
      status: "todo",
    });
  });

  it("started_at is set the first time a card enters doing", () => {
    const plan = planStatusChange(owned, "doing", { doneWhen: "PR merged" }, clock);
    expect(plan.patch).toEqual({ status: "doing", doneWhen: "PR merged", startedAt: NOW });
  });

  it("started_at is kept on later entries into doing", () => {
    const plan = planStatusChange(
      { ...owned, doneWhen: "x", startedAt: EARLIER },
      "doing",
      {},
      clock,
    );
    expect(plan.patch.startedAt).toBeUndefined();
  });

  it("done_at is set when entering done", () => {
    const plan = planStatusChange(owned, "done", { evidence: " link ", size: "large" }, clock);
    expect(plan.patch).toEqual({ status: "done", evidence: "link", size: "large", doneAt: NOW });
  });

  it("done_at is cleared when reopening", () => {
    const plan = planStatusChange(
      { ...owned, status: "done", evidence: "e", size: "small", doneAt: EARLIER },
      "todo",
      {},
      clock,
    );
    expect(plan.patch.doneAt).toBeNull();
  });

  it("discarded_at is set when discarding, and the reason is returned for the event body", () => {
    const plan = planStatusChange(owned, "discarded", { reason: " duplicate of SOLAR-1 " }, clock);
    expect(plan.patch).toEqual({ status: "discarded", discardedAt: NOW });
    expect(plan.reason).toBe("duplicate of SOLAR-1");
    expect(plan.from).toBe("todo");
    expect(plan.to).toBe("discarded");
  });

  it("discard does not require an owner", () => {
    expect(planStatusChange(blank, "discarded", { reason: "no" }, clock).patch.status).toBe(
      "discarded",
    );
  });

  it("discard requires a reason", () => {
    const error = caught(() => planStatusChange(owned, "discarded", {}, clock));
    expect(error.toJSON()).toEqual({
      code: "missing_fields",
      message: "To move to discarded, missing: reason",
      missing: ["reason"],
    });
  });

  it("entering waiting stores waiting_for and recheck_on", () => {
    const plan = planStatusChange(
      owned,
      "waiting",
      { waitingFor: "client answer", recheckOn: "2026-11-12" },
      clock,
    );
    expect(plan.patch).toEqual({
      status: "waiting",
      waitingFor: "client answer",
      recheckOn: "2026-11-12",
    });
  });

  it("leaving waiting clears waiting_for and recheck_on", () => {
    const plan = planStatusChange(
      { ...owned, status: "waiting", waitingFor: "x", recheckOn: "2026-11-11", doneWhen: "y" },
      "doing",
      {},
      clock,
    );
    expect(plan.patch.waitingFor).toBeNull();
    expect(plan.patch.recheckOn).toBeNull();
  });

  it("waiting_for passed to a non-waiting target is ignored", () => {
    const plan = planStatusChange(owned, "todo", { waitingFor: "x" }, clock);
    expect(plan.patch).toEqual({ status: "todo" });
  });

  it("any transition is allowed when requirements are met", () => {
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        const plan = planStatusChange(
          { ...owned, status: from },
          to,
          fullFields,
          clock,
        );
        expect(plan.patch.status).toBe(to);
      }
    }
  });
});

describe("planStatusChange: invalid values", () => {
  it("recheck_on in the past", () => {
    const error = caught(() =>
      planStatusChange(owned, "waiting", { waitingFor: "x", recheckOn: "2026-11-09" }, clock),
    );
    expect(error.code).toBe("invalid_value");
    expect(error.message).toBe("recheck_on must be today or later (today is 2026-11-10).");
  });

  it("recheck_on today is accepted", () => {
    expect(
      planStatusChange(owned, "waiting", { waitingFor: "x", recheckOn: "2026-11-10" }, clock).patch
        .recheckOn,
    ).toBe("2026-11-10");
  });

  it("today is computed in the org timezone, not UTC", () => {
    // 01:00 UTC on the 11th is still the 10th (22:00) in São Paulo.
    const late: Clock = { now: new Date("2026-11-11T01:00:00.000Z"), timezone: TZ };
    expect(
      planStatusChange(owned, "waiting", { waitingFor: "x", recheckOn: "2026-11-10" }, late).patch
        .recheckOn,
    ).toBe("2026-11-10");
    const utc: Clock = { ...late, timezone: "UTC" };
    expect(
      caught(() =>
        planStatusChange(owned, "waiting", { waitingFor: "x", recheckOn: "2026-11-10" }, utc),
      ).code,
    ).toBe("invalid_value");
  });

  it("recheck_on already on the card and now past is rejected when staying in waiting", () => {
    const error = caught(() =>
      planStatusChange(
        { ...owned, status: "waiting", waitingFor: "x", recheckOn: "2026-11-01" },
        "waiting",
        {},
        clock,
      ),
    );
    expect(error.code).toBe("invalid_value");
  });

  it("recheck_on not a real day", () => {
    expect(
      caught(() =>
        planStatusChange(owned, "waiting", { waitingFor: "x", recheckOn: "2026-02-30" }, clock),
      ).code,
    ).toBe("invalid_value");
  });

  it("unknown status", () => {
    const error = caught(() => planStatusChange(owned, "review", {}, clock));
    expect(error.code).toBe("invalid_value");
    expect(error.missing).toBeUndefined();
  });

  it("unknown size", () => {
    const error = caught(() =>
      planStatusChange(owned, "done", { evidence: "x", size: "huge" }, clock),
    );
    expect(error.code).toBe("invalid_value");
  });
});

describe("planCreate", () => {
  const ctx = { ...clock, actorUserId: "actor", client: "claude-code" };

  it("defaults owner and requester to the actor, status to inbox, records creator and client", () => {
    const values = planCreate({ project: "solar", title: "  Write the spec  " }, ctx);
    expect(values).toEqual({
      title: "Write the spec",
      definition: null,
      status: "inbox",
      ownerId: "actor",
      requesterId: "actor",
      createdById: "actor",
      createdVia: "claude-code",
      doneWhen: null,
      waitingFor: null,
      recheckOn: null,
      evidence: null,
      size: null,
      dueOn: null,
      startedAt: null,
      doneAt: null,
      discardedAt: null,
    });
  });

  it("keeps an explicit owner and requester", () => {
    const values = planCreate(
      { project: "solar", title: "Review PR", ownerId: "o", requesterId: "r" },
      ctx,
    );
    expect([values.ownerId, values.requesterId, values.createdById]).toEqual(["o", "r", "actor"]);
  });

  it("requires title and project", () => {
    const error = caught(() => planCreate({}, ctx));
    expect(error.toJSON()).toEqual({
      code: "missing_fields",
      message: "To create the card, missing: title, project",
      missing: ["title", "project"],
    });
  });

  it("lists create and status requirements together", () => {
    const error = caught(() => planCreate({ status: "done" }, ctx));
    expect(error.missing).toEqual(["title", "project", "evidence", "size"]);
    expect(error.message).toBe("To create the card in done, missing: title, project, evidence, size");
  });

  it("quick record: done in one call needs evidence and size", () => {
    expect(
      caught(() => planCreate({ project: "solar", title: "Publish post", status: "done" }, ctx))
        .missing,
    ).toEqual(["evidence", "size"]);
    expect(
      caught(() =>
        planCreate(
          { project: "solar", title: "Publish post", status: "done", evidence: "link" },
          ctx,
        ),
      ).missing,
    ).toEqual(["size"]);
  });

  it("quick record: sets done_at", () => {
    const values = planCreate(
      { project: "solar", title: "Publish post", status: "done", evidence: "link", size: "small" },
      ctx,
    );
    expect(values).toMatchObject({
      status: "done",
      evidence: "link",
      size: "small",
      doneAt: NOW,
      startedAt: null,
    });
  });

  it("create in doing needs done_when and sets started_at", () => {
    expect(
      caught(() => planCreate({ project: "solar", title: "Fix bug", status: "doing" }, ctx)).missing,
    ).toEqual(["done_when"]);
    const values = planCreate(
      { project: "solar", title: "Fix bug", status: "doing", doneWhen: "tests pass" },
      ctx,
    );
    expect(values.startedAt).toEqual(NOW);
  });

  it("create in waiting needs waiting_for and recheck_on, today or later", () => {
    expect(
      caught(() => planCreate({ project: "solar", title: "Get logo", status: "waiting" }, ctx))
        .missing,
    ).toEqual(["waiting_for", "recheck_on"]);
    expect(
      caught(() =>
        planCreate(
          {
            project: "solar",
            title: "Get logo",
            status: "waiting",
            waitingFor: "designer",
            recheckOn: "2026-11-09",
          },
          ctx,
        ),
      ).code,
    ).toBe("invalid_value");
  });

  it("create in todo is satisfied by the default owner", () => {
    expect(planCreate({ project: "solar", title: "Plan week", status: "todo" }, ctx).ownerId).toBe(
      "actor",
    );
  });

  it("cannot create a card already discarded", () => {
    expect(
      caught(() => planCreate({ project: "solar", title: "Nope", status: "discarded" }, ctx)).code,
    ).toBe("invalid_value");
  });

  it("unknown status and size", () => {
    expect(caught(() => planCreate({ project: "solar", title: "abc", status: "x" }, ctx)).code).toBe(
      "invalid_value",
    );
    expect(
      caught(() =>
        planCreate(
          { project: "solar", title: "abc", status: "done", evidence: "e", size: "xl" },
          ctx,
        ),
      ).code,
    ).toBe("invalid_value");
  });

  it("title length 3–120", () => {
    expect(caught(() => planCreate({ project: "solar", title: "ab" }, ctx)).code).toBe(
      "invalid_value",
    );
    expect(caught(() => planCreate({ project: "solar", title: "x".repeat(121) }, ctx)).code).toBe(
      "invalid_value",
    );
    expect(planCreate({ project: "solar", title: "abc" }, ctx).title).toBe("abc");
    expect(planCreate({ project: "solar", title: "x".repeat(120) }, ctx).title).toHaveLength(120);
  });
});

describe("validateTitle", () => {
  it("trims before measuring", () => {
    expect(() => validateTitle("  ab  ")).toThrow(CaldoError);
    expect(validateTitle("  abc  ")).toBe("abc");
  });
});
