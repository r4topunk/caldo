import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CardSchema,
  CheckInOutput,
  CheckOutOutput,
  CreateCardInput,
  CreateTokenOutput,
  FeedQuery,
  parseInput,
  SearchCardsInput,
  SetStatusInput,
  UpdateCardInput,
  MCP_TOOLS,
  V0_TOOLS,
} from "./index";

describe("v0 tool registry", () => {
  it("has exactly the eight v0 tools", () => {
    expect(Object.keys(V0_TOOLS).sort()).toEqual(
      [
        "check_in",
        "check_out",
        "create_card",
        "get_card",
        "log_update",
        "search_cards",
        "set_status",
        "update_card",
      ].sort(),
    );
  });

  it("adds the three objective tools and the three project tools", () => {
    expect(Object.keys(MCP_TOOLS).sort()).toEqual(
      [
        ...Object.keys(V0_TOOLS),
        "create_objective",
        "review_objectives",
        "update_objective",
        "join_project",
        "leave_project",
        "list_projects",
      ].sort(),
    );
  });

  it.each(Object.entries(MCP_TOOLS))("%s converts to JSON Schema", (_, tool) => {
    expect(() => z.toJSONSchema(tool.input)).not.toThrow();
    expect(() => z.toJSONSchema(tool.output)).not.toThrow();
  });
});

describe("inputs", () => {
  it("create_card: quick record", () => {
    const input = CreateCardInput.parse({
      project: "solar",
      title: "Publish post",
      status: "done",
      evidence: "https://x.com/solar/status/1",
      size: "small",
    });
    expect(input.status).toBe("done");
  });

  it("create_card: discarded is not a create status", () => {
    expect(CreateCardInput.safeParse({ project: "solar", title: "x", status: "discarded" }).success).toBe(
      false,
    );
  });

  it("missing required fields become missing_fields", () => {
    let error: unknown;
    try {
      parseInput(CreateCardInput, {});
    } catch (e) {
      error = e;
    }
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      code: "missing_fields",
      message: "Missing: project, title",
      missing: ["project", "title"],
    });
  });

  it("a missing enum is a missing field too", () => {
    expect(() => parseInput(SetStatusInput, { ref: "SOLAR-1" })).toThrow(
      expect.objectContaining({ code: "missing_fields", missing: ["status"] }),
    );
  });

  it("wrong values become invalid_value", () => {
    expect(() => parseInput(SetStatusInput, { ref: "SOLAR-1", status: "review" })).toThrow(
      expect.objectContaining({ code: "invalid_value" }),
    );
    expect(() =>
      parseInput(SetStatusInput, { ref: "SOLAR-1", status: "waiting", recheck_on: "2026-13-01" }),
    ).toThrow(expect.objectContaining({ code: "invalid_value" }));
  });

  it("refs and handles", () => {
    expect(SetStatusInput.safeParse({ ref: "SOLAR-42", status: "todo" }).success).toBe(true);
    expect(SetStatusInput.safeParse({ ref: "SOLAR", status: "todo" }).success).toBe(false);
    // Owner and requester take a handle (with or without @) or a display name; the service resolves it.
    expect(UpdateCardInput.safeParse({ ref: "SOLAR-1", owner: "@ralf" }).success).toBe(true);
    expect(UpdateCardInput.safeParse({ ref: "SOLAR-1", owner: "Zimá Rodrigues" }).success).toBe(true);
    expect(UpdateCardInput.safeParse({ ref: "SOLAR-1", owner: "   " }).success).toBe(false);
    expect(UpdateCardInput.safeParse({ ref: "SOLAR-1", owner: "ralf", due_on: null }).success).toBe(
      true,
    );
  });

  it("search limit is at most 10", () => {
    expect(SearchCardsInput.safeParse({ limit: 10 }).success).toBe(true);
    expect(SearchCardsInput.safeParse({ limit: 11 }).success).toBe(false);
  });

  it("feed query coerces limit from the query string", () => {
    expect(FeedQuery.parse({ limit: "20", person: "ralf" })).toEqual({ limit: 20, person: "ralf" });
  });
});

describe("outputs", () => {
  const card = {
    ref: "SOLAR-42",
    project: "solar",
    workstream: null,
    objective: null,
    title: "Write the spec",
    definition: null,
    done_when: null,
    status: "inbox",
    owner: "ralf",
    co_owners: ["xvito"],
    requester: "ralf",
    created_by: "ralf",
    created_via: "claude-code",
    waiting_for: null,
    recheck_on: null,
    evidence: null,
    size: null,
    due_on: null,
    start_on: null,
    priority: null,
    started_at: null,
    done_at: null,
    discarded_at: null,
    created_at: "2026-11-10T15:00:00.000Z",
    updated_at: "2026-11-10T15:00:00.000Z",
  };

  it("card", () => {
    expect(CardSchema.parse(card)).toEqual(card);
  });

  it("check_in has sections 1-7, attention_count, pending and objectives_closing in order and no legacy_pending", () => {
    expect(Object.keys(CheckInOutput.shape)).toEqual([
      "day",
      "since",
      "me",
      "new_requests",
      "mentions",
      "followed_updates",
      "mine",
      "waiting_due",
      "stale",
      "yesterday_open",
      "attention_count",
      "pending",
      "objectives_closing",
    ]);
  });

  it("check_out", () => {
    const parsed = CheckOutOutput.parse({
      day: "2026-11-10",
      projects: [],
      done_by_size: { small: 2, medium: 1, large: 0 },
      doing_without_event_today: [],
    });
    expect(parsed.done_by_size.small).toBe(2);
  });

  it("token secret carries the prefix", () => {
    const token = {
      id: "6f1c2a3e-1b2c-4d5e-8f90-1234567890ab",
      name: "laptop",
      prefix: "caldo_pat_ab12",
      client_label: "claude-code",
      created_at: "2026-11-10T15:00:00.000Z",
      last_used_at: null,
      revoked_at: null,
    };
    expect(CreateTokenOutput.safeParse({ token, secret: "caldo_pat_xyz" }).success).toBe(true);
    expect(CreateTokenOutput.safeParse({ token, secret: "ghp_xyz" }).success).toBe(false);
  });
});
