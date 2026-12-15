import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CardPageResponse, DayCard, ObjectiveItem, PersonDayResponse, ProjectPageResponse } from "@/contracts";
import { CardPage } from "@/components/feed/card-page";
import { RefText } from "@/components/feed/ref-text";
import { PersonDayView } from "@/components/me/person-day-view";
import { ProjectView } from "./project-view";
import { parseProjectParams, projectWords } from "./words";

const person = (handle: string, name = handle) => ({ handle, name, avatar_url: null });
const project = { id: "00000000-0000-4000-8000-000000000001", slug: "SOLAR", name: "SOLAR", icon_url: null };
const now = new Date("2026-12-10T15:00:00.000Z");

const objective = (over: Partial<ObjectiveItem> = {}): ObjectiveItem => ({
  ref: "SOLAR-O1",
  title: "Infra fora do cartão da Lia",
  measure: "Nenhuma cobrança no cartão da Lia",
  owner: person("xvito", "Vito"),
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  status: "active",
  outcome: null,
  close_note: null,
  close_link: null,
  closed_at: null,
  closed_by: null,
  done_count: 3,
  open_count: 1,
  last_event_at: "2026-12-09T12:00:00.000Z",
  idle_days: 1,
  stalled: false,
  closing: false,
  ...over,
});

const head = (over: Partial<ProjectPageResponse> = {}) => ({
  project: { ...project, archived: false },
  viewer: person("ralfdev", "ralf"),
  timezone: "America/Sao_Paulo",
  today: "2026-12-10",
  open_count: 8,
  done_this_week: 2,
  done_count: 10,
  members: [],
  workstreams: [],
  workstream: null,
  objectives: {
    active: [objective(), objective({ ref: "SOLAR-O2", title: "Stake 8k → 10k", owner: person("ralfdev", "ralf"), done_count: 0, open_count: 2, idle_days: 9, stalled: true })],
    without_objective: { open_count: 7, done_count: 4, from: "2026-11-27", to: "2026-12-10" },
    closed_count: 1,
  },
  objective_filter: null,
  ...over,
});

const openPage = (over: Partial<ProjectPageResponse> = {}): ProjectPageResponse => ({
  ...head(over),
  tab: "open",
  counts: { doing: 0, waiting: 0, todo: 0, inbox: 0 },
  overdue_count: 0,
  stale_count: 0,
  groups: [],
}) as ProjectPageResponse;

const renderProject = (data: ProjectPageResponse, locale: "pt" | "en" = "pt", query = {}) =>
  renderToStaticMarkup(createElement(ProjectView, { data, query, now, locale }));

describe("Projeto: objectives (CALDO-41)", () => {
  it("parses the objective filter from the URL", () => {
    expect(parseProjectParams({ objective: "SOLAR-O1" }).objective).toBe("SOLAR-O1");
    expect(parseProjectParams({ objective: " " }).objective).toBeUndefined();
    expect(parseProjectParams({ tab: "objectives" }).tab).toBe("objectives");
  });

  it("shows the block above the tabs with counts, owner, stalled days and measure, no percentage", () => {
    const html = renderProject(openPage());
    expect(html).toContain("Objetivos · dezembro");
    expect(html).toContain("Infra fora do cartão da Lia");
    expect(html).toContain("3 feitos · 1 aberto");
    expect(html).toContain("0 feitos · 2 abertos");
    expect(html).toContain("parado há 9 dias");
    expect(html).toContain("medida: Nenhuma cobrança no cartão da Lia");
    expect(html).toContain("Sem objetivo: <b>7</b>");
    expect(html).toContain("4 feitos em 14 dias");
    expect(html).toContain('href="/p/solar?objective=SOLAR-O1"');
    expect(html).toContain('href="/p/solar?objective=none"');
    expect(html).toContain("Objetivos fechados");
    expect(html).not.toContain("%");
    expect(html.indexOf("Objetivos · dezembro")).toBeLessThan(html.indexOf('class="tabs"'));
  });

  it("names the block and the closed period after the objectives' period, not today", () => {
    const pt = projectWords("pt");
    const en = projectWords("en");
    const dec = { period_start: "2026-12-01", period_end: "2026-12-31" };
    const half = { period_start: "2026-12-01", period_end: "2026-12-14" };
    expect(pt.objectivesTitle([dec, dec])).toBe("Objetivos · dezembro");
    expect(en.objectivesTitle([dec])).toBe("Objectives · December");
    expect(pt.objectivesTitle([half, half])).toBe("Objetivos · 01/12 → 14/12");
    expect(pt.objectivesTitle([dec, half])).toBe("Objetivos");
    expect(en.objectivesTitle([dec, half])).toBe("Objectives");
    expect(pt.objectivePeriod("2026-12-01", "2026-12-31")).toBe("dezembro de 2026");
    expect(pt.objectivePeriod("2026-12-01", "2026-12-14")).toBe("01/12 → 14/12");
    expect(pt.objectivePeriod("2026-02-01", "2026-02-28")).toBe("fevereiro de 2026");
    expect(en.objectivePeriod("2026-12-01", "2026-12-31")).toBe("December 2026");
    // A November objective still reads as November when viewed in December.
    const html = renderProject(
      openPage({
        objectives: { ...head().objectives, active: [objective({ period_start: "2026-11-01", period_end: "2026-11-30" })] },
      }),
    );
    expect(html).toContain("Objetivos · novembro");
  });

  it("renders in English", () => {
    const html = renderProject(openPage(), "en");
    expect(html).toContain("Objectives · December");
    expect(html).toContain("3 done · 1 open");
    expect(html).toContain("idle for 9 days");
    expect(html).toContain("No objective:");
    expect(html).toContain("Closed objectives");
  });

  it("hides the block and the closed tab when the project has no objectives", () => {
    const html = renderProject(
      openPage({
        objectives: {
          active: [],
          without_objective: { open_count: 7, done_count: 0, from: "2026-11-27", to: "2026-12-10" },
          closed_count: 0,
        },
      }),
    );
    expect(html).not.toContain("Objetivos");
    expect(html).not.toContain("Sem objetivo");
  });

  it("marks the applied objective filter and clears it from the same link", () => {
    const html = renderProject(openPage({ objective_filter: "SOLAR-O1" }), "pt", { objective: "SOLAR-O1" });
    expect(html).toMatch(/<a class="ref" aria-pressed="true" title="SOLAR-O1" href="\/p\/solar">O1</);
    expect(html).toContain('<a aria-pressed="false" href="/p/solar">Todos</a>');
    expect(html).toContain('aria-label="Filtro de objetivo"');
    expect(html).toContain("Nada aberto com este filtro de objetivo.");
  });

  it("lists closed objectives with period, verdict, note and cards", () => {
    const data = {
      ...head(),
      tab: "objectives",
      closed: [
        {
          ...objective({
            ref: "SOLAR-O3",
            title: "Pagamentos da SOLAR",
            period_start: "2026-11-01",
            period_end: "2026-11-30",
            status: "closed",
            outcome: "partial",
            close_note: "Falta a Namecheap (SOLAR-57).",
            close_link: "https://github.com/o/r/pull/1",
            closed_at: "2026-11-30T20:00:00.000Z",
            closed_by: person("xvito", "Vito"),
          }),
          cards: [
            { ref: "SOLAR-56", title: "Trocar cartão do Pinata", status: "done", owner: null, size: "small", done_at: "2026-11-20T12:00:00.000Z", last_event_at: "2026-11-20T12:00:00.000Z" },
            { ref: "SOLAR-57", title: "Trocar Namecheap", status: "doing", owner: null, size: null, done_at: null, last_event_at: "2026-11-25T12:00:00.000Z" },
          ],
        },
      ],
    } as ProjectPageResponse;
    const html = renderProject(data, "pt", { tab: "objectives" });
    expect(html).toContain("novembro de 2026");
    expect(html).toContain('class="chip st-waiting">parcial');
    expect(html).toContain('href="/c/SOLAR-57"');
    expect(html).toContain("Trocar cartão do Pinata");
    expect(html).toContain("fechado por");
    expect(renderProject(data, "en", { tab: "objectives" })).toContain("November 2026");
    expect(renderProject({ ...data, closed: [] } as ProjectPageResponse)).toContain("Nenhum objetivo fechado ainda.");
  });

  it("names outcomes in both languages", () => {
    expect(projectWords("pt").outcome.met).toBe("batido");
    expect(projectWords("en").outcome.dropped).toBe("dropped");
    expect(projectWords("pt").objectiveCounts(0, 0)).toBe("sem cards");
  });
});

const cardPage = (over: Partial<CardPageResponse> = {}): CardPageResponse => ({
  today: "2026-12-10",
  timezone: "America/Sao_Paulo",
  viewer: person("ralfdev", "ralf"),
  project,
  workstream: { slug: "tesouro", name: "tesouro" },
  objective: null,
  project_has_objectives: false,
  project_has_active_objectives: false,
  card: {
    ref: "SOLAR-58",
    title: "Trocar cartão do Pinata",
    definition: null,
    status: "doing",
    outcome: "doing",
    owner: null,
    co_owners: [],
    requester: person("ralfdev", "ralf"),
    due_on: null,
    done_when: null,
    waiting_for: null,
    recheck_on: null,
    evidence: null,
    evidence_link: null,
    size: null,
    started_at: null,
    created_at: "2026-12-01T12:00:00.000Z",
    created_via: "claude-code",
  },
  subtasks: [],
  followers: [],
  events: [],
  links: [],
  citations: { cites: [], cited_by: [] },
  ...over,
});

describe("Card page: objective line (CALDO-41)", () => {
  const render = (data: CardPageResponse, locale: "pt" | "en" = "pt") =>
    renderToStaticMarkup(createElement(CardPage, { data, locale }));

  it("shows the objective after Frente with its last day", () => {
    const html = render(cardPage({ objective: objective(), project_has_objectives: true }));
    expect(html).toContain("<dt>Objetivo</dt>");
    expect(html.indexOf("<dt>Frente</dt>")).toBeLessThan(html.indexOf("<dt>Objetivo</dt>"));
    expect(html).toContain('href="/p/solar?objective=SOLAR-O1"');
    expect(html).toContain("Infra fora do cartão da Lia");
    expect(html).toMatch(/até [^<]*31 dez/);
    expect(render(cardPage({ objective: objective(), project_has_objectives: true }), "en")).toContain("<dt>Objective</dt>");
  });

  it("says none and offers the agent phrase when the project has objectives", () => {
    const html = render(cardPage({ project_has_objectives: true, project_has_active_objectives: true }));
    expect(html).toContain("nenhum");
    expect(html).toContain("Diga ao seu agente");
    expect(html).toContain("liga o SOLAR-58 a um objetivo");
  });

  it("says none without the agent phrase when the project only has closed objectives", () => {
    const html = render(cardPage({ project_has_objectives: true, project_has_active_objectives: false }));
    expect(html).toContain("<dt>Objetivo</dt>");
    expect(html).toContain("nenhum");
    expect(html).not.toContain("liga o SOLAR-58 a um objetivo");
  });

  it("hides the line in a project without objectives", () => {
    expect(render(cardPage())).not.toContain("Objetivo");
  });
});

describe("Meu dia and free text (CALDO-41)", () => {
  const dayCard = (over: Partial<DayCard>): DayCard => ({
    ref: "SOLAR-56",
    title: "Trocar cartão do Pinata",
    status: "doing",
    project,
    latest_at: "2026-12-10T12:00:00.000Z",
    done_when: null,
    idle_business_days: 0,
    stale: false,
    waiting_for: null,
    recheck_on: null,
    days_overdue: null,
    due_on: null,
    requester: null,
    shared_with: [],
    asked_at: "2026-12-01T12:00:00.000Z",
    objective: null,
    ...over,
  });

  it("tags an open card linked to an objective with → O1", () => {
    const data: PersonDayResponse = {
      day: "2026-12-10",
      timezone: "America/Sao_Paulo",
      viewer: person("ralfdev", "ralf"),
      person: person("ralfdev", "ralf"),
      is_viewer: true,
      attention: [],
      open: {
        doing: [dayCard({ objective: "SOLAR-O1" })],
        waiting: [],
        todo: [dayCard({ ref: "SOLAR-60", status: "todo", objective: null })],
      },
      recorded_today: [],
      following: [],
      check: null,
    };
    const html = renderToStaticMarkup(createElement(PersonDayView, { data, now, locale: "pt" }));
    expect(html).toContain("→ O1");
    expect(html.match(/→ O/g)).toHaveLength(1);
  });

  it("links objective refs in free text to the filtered project page", () => {
    const html = renderToStaticMarkup(createElement(RefText, { text: "avança SOLAR-O1 com SOLAR-56" }));
    expect(html).toContain('href="/p/solar?objective=SOLAR-O1"');
    expect(html).toContain('href="/c/SOLAR-56"');
  });
});
