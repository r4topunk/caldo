import { describe, expect, it } from "vitest";
import {
  activityApiUrl,
  activityUrl,
  cleared,
  isFiltered,
  parseActivityParams,
  toggle,
  withProjects,
} from "./activity-url";

const EMPTY = parseActivityParams({});

describe("parseActivityParams", () => {
  it("defaults to 7 days, every event, no filter", () => {
    expect(EMPTY).toEqual({
      period: "7d",
      q: "",
      projects: [],
      ws: [],
      people: [],
      types: [],
      statuses: [],
    });
    expect(activityUrl(EMPTY)).toBe("/feed");
    expect(isFiltered(EMPTY)).toBe(false);
  });

  it("reads every param, repeated ones deduplicated and lower case", () => {
    const s = parseActivityParams({
      period: "30d",
      tab: "mine",
      q: "  BIRCH-15 landing ",
      project: ["BIRCH", "kite", "birch"],
      ws: ["birch.site", "kite._"],
      person: ["@Skyler", "ralf"],
      type: ["update", "done"],
      status: "doing",
    });
    expect(s).toEqual({
      period: "30d",
      q: "BIRCH-15 landing",
      projects: ["birch", "kite"],
      ws: ["birch.site", "kite._"],
      people: ["skyler", "ralf"],
      types: ["update", "done"],
      statuses: ["doing"],
    });
    expect(isFiltered(s)).toBe(true);
  });

  it("drops unreadable values", () => {
    const s = parseActivityParams({
      period: "year",
      tab: "everything",
      project: ["birch", "bad slug!", ""],
      ws: ["solar.site", "birch.Site Nova", "birch", "birch.site"],
      person: "<script>",
      type: ["update", "nope"],
      status: ["done", "archived"],
    });
    expect(s).toMatchObject({
      period: "7d",
      projects: ["birch"],
      ws: ["birch.site"], // solar is not a selected project; "Site Nova" is not a slug
      people: [],
      types: ["update"],
      statuses: ["done"],
    });
    expect(parseActivityParams({ q: "x".repeat(300) }).q).toHaveLength(200);
  });

  it("maps the by-card periods", () => {
    expect(parseActivityParams({ period: "day" }).period).toBe("today");
    expect(parseActivityParams({ period: "week" }).period).toBe("7d");
  });
});

describe("activityUrl", () => {
  it("round-trips through the URL", () => {
    const s = parseActivityParams({
      period: "today",
      q: "#258",
      project: ["birch"],
      ws: "birch._",
      person: "ralf",
      type: "status",
      status: ["waiting", "todo"],
    });
    const url = activityUrl(s);
    expect(url).toBe(
      "/feed?period=today&q=%23258&project=birch&ws=birch._&person=ralf&type=status&status=waiting&status=todo",
    );
    const back = parseActivityParams(Object.fromEntries(
      [...new URLSearchParams(url.split("?")[1]).keys()].map((k) => [
        k,
        new URLSearchParams(url.split("?")[1]).getAll(k),
      ]),
    ));
    expect(back).toEqual(s);
  });

  it("ignores the removed views: old tab= links land on everything", () => {
    expect(parseActivityParams({ tab: "mine", project: "solar" })).toEqual({ ...EMPTY, projects: ["solar"] });
    expect(activityUrl(parseActivityParams({ tab: "requests" }))).toBe("/feed");
  });

  it("builds the API URL with an optional cursor", () => {
    const s = { ...EMPTY, projects: ["solar"] };
    expect(activityApiUrl(s)).toBe("/api/v1/feed/activity?period=7d&project=solar");
    expect(activityApiUrl(s, "abc")).toBe("/api/v1/feed/activity?period=7d&project=solar&cursor=abc");
  });

  it("toggles values, drops workstreams with their project, clears filters", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
    const s = { ...EMPTY, projects: ["birch", "solar"], ws: ["birch.site", "solar._"], period: "30d" as const, q: "x" };
    expect(withProjects(s, ["solar"]).ws).toEqual(["solar._"]);
    expect(cleared(s)).toEqual({ ...EMPTY, period: "30d" });
  });
});
