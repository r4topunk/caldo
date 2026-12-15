import { FolderIcon, LayersIcon, UsersIcon } from "lucide-react";
import { ACTIVITY_PERIODS, type ActivityResponse } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { ActivityList } from "./activity-list";
import { ActivitySearch } from "./activity-search";
import {
  type ActivityState,
  activityUrl,
  activityApiUrl,
  cleared,
  isFiltered,
  toggle,
  withProjects,
} from "./activity-url";
import type { Density } from "./density";
import { DensityProvider, DensityScope, DensityToggle } from "./density-control";
import { FacetMenu, type FacetOption } from "./facet-menu";
import { Segmented } from "./segmented";
import { SeenMarker } from "./seen-marker";
import { TickNum } from "./tick-num";
import { ToggleLink } from "./toggle-link";
import { feedWords } from "./words";

/**
 * Atividade (/feed), DESIGN.md "Screen anatomy": the title, one filter bar (search, Projeto,
 * Pessoa, Frente after a project | period, density), the active-filter line when a filter is on,
 * then the period's moments newest first, grouped by day. Filters and period are links to URL
 * states (activity-url.ts); density is a cookie (density.ts).
 */
export function ActivityView({
  activity,
  state,
  density,
  markSeen,
  locale,
}: {
  locale: Locale;
  activity: ActivityResponse;
  state: ActivityState;
  density: Density;
  /** Server action that moves the viewer's "visto até aqui". */
  markSeen: (at: string) => Promise<void>;
}) {
  const { totals, viewer, timezone } = activity;
  const m = messages(locale);
  const w = feedWords(locale);
  const today = activity.to;
  const filtered = isFiltered(state);
  // Only the unfiltered timeline moves the line: a filtered page hides events the person has not seen.
  const newest = activity.events.reduce<string | null>(
    (max, e) => (!max || Date.parse(e.entry.at) > Date.parse(max) ? e.entry.at : max),
    null,
  );
  const marks = newest && !filtered && (!activity.seen_at || Date.parse(newest) > Date.parse(activity.seen_at));

  return (
    <DensityProvider initial={density}>
      <div className="atv">
        <header className="atv-head">
          <h1>{m.feed.title}</h1>
          <p className="sub">{m.feed.sub}</p>
        </header>

        <div className="filters">
          <FilterBar activity={activity} state={state} locale={locale} />
          {filtered ? <ActiveLine activity={activity} state={state} locale={locale} /> : null}
        </div>

        {activity.events.length === 0 ? (
          totals.period === 0 ? (
            <div className="empty">
              {m.feed.noEvents(w.periodPhrase[activity.period])}
              {activity.period !== "30d" ? (
                <>
                  <br />
                  <ToggleLink className="act" href={activityUrl({ ...state, period: "30d" })}>
                    {m.feed.see30}
                  </ToggleLink>
                </>
              ) : null}
            </div>
          ) : (
            <div className="empty">
              {m.feed.noEventsFiltered(w.periodPhrase[activity.period])}
              {filtered ? (
                <>
                  <br />
                  <ToggleLink className="act" href={activityUrl(cleared(state))}>
                    {m.common.clearFilters}
                  </ToggleLink>
                </>
              ) : null}
            </div>
          )
        ) : (
          <DensityScope>
            {marks && newest ? <SeenMarker at={newest} mark={markSeen} /> : null}
            <ActivityList
              key={activityApiUrl(state)}
              events={activity.events}
              cursor={activity.next_cursor}
              state={state}
              viewer={viewer.handle}
              timezone={timezone}
              today={today}
              seenAt={activity.seen_at}
              locale={locale}
            />
          </DensityScope>
        )}
      </div>
    </DensityProvider>
  );
}

// ---------------------------------------------------------------- the bar

/**
 * One line, two groups: what to show (search, Projeto, Pessoa, Frente once a project is set), a
 * divider, how to show it (period, density). Tipo and Status left the bar; their URL params still
 * filter (old links) and show in the active line.
 */
function FilterBar({ activity, state, locale }: { activity: ActivityResponse; state: ActivityState; locale: Locale }) {
  const { facets, viewer } = activity;
  const m = messages(locale);
  const w = feedWords(locale);

  const projects: FacetOption[] = facets.projects.map((p) => {
    const slug = p.slug.toLowerCase();
    return {
      value: slug,
      label: p.name,
      count: p.count,
      selected: p.selected,
      href: activityUrl(withProjects(state, toggle(state.projects, slug))),
      mark: { kind: "project", project: p },
    };
  });

  const several = state.projects.length > 1;
  const projectName = (slug: string) => facets.projects.find((p) => p.slug.toLowerCase() === slug)?.name ?? slug;
  const workstreams: FacetOption[] = facets.workstreams.map((ws) => ({
    value: ws.value,
    label: ws.name ?? m.feed.noWorkstream,
    count: ws.count,
    selected: ws.selected,
    href: activityUrl({ ...state, ws: toggle(state.ws, ws.value) }),
    ...(several ? { group: projectName(ws.project) } : {}),
  }));

  // "Você" first, then by activity (the facet comes sorted by count).
  const me = viewer.handle.toLowerCase();
  const people: FacetOption[] = [
    ...facets.people.filter((p) => p.handle.toLowerCase() === me),
    ...facets.people.filter((p) => p.handle.toLowerCase() !== me),
  ].map((p) => {
    const handle = p.handle.toLowerCase();
    return {
      value: handle,
      label: handle === me ? m.common.youCap : p.name,
      count: p.count,
      selected: p.selected,
      href: activityUrl({ ...state, people: toggle(state.people, handle) }),
      mark: { kind: "person", person: p },
    };
  });

  return (
    <div className="abar" role="group" aria-label={m.feed.filters}>
      <ActivitySearch state={state} locale={locale} />
      <FacetMenu
        locale={locale}
        label={m.feed.project}
        icon={<FolderIcon className="ic" aria-hidden="true" />}
        options={projects}
        clearHref={activityUrl(withProjects(state, []))}
        filterPlaceholder={m.feed.findProject}
      />
      <FacetMenu
        locale={locale}
        label={m.feed.person}
        icon={<UsersIcon className="ic" aria-hidden="true" />}
        options={people}
        viewer={viewer.handle}
        clearHref={activityUrl({ ...state, people: [] })}
        filterPlaceholder={m.feed.findPerson}
      />
      {state.projects.length > 0 ? (
        <FacetMenu
          locale={locale}
          label={m.feed.workstream}
          icon={<LayersIcon className="ic" aria-hidden="true" />}
          options={workstreams}
          clearHref={activityUrl({ ...state, ws: [] })}
          filterPlaceholder={m.feed.findWorkstream}
        />
      ) : null}
      <span className="vsep" aria-hidden="true" />
      <Segmented label={m.feed.period}>
        {ACTIVITY_PERIODS.map((p) => (
          <ToggleLink key={p} href={activityUrl({ ...state, period: p })} pressed={state.period === p}>
            {w.period[p]}
          </ToggleLink>
        ))}
      </Segmented>
      <DensityToggle locale={locale} />
    </div>
  );
}

// ---------------------------------------------------------------- active filters

/** "N de M eventos · Kite, Lima · Limpar": only when a filter is on. */
function ActiveLine({ activity, state, locale }: { activity: ActivityResponse; state: ActivityState; locale: Locale }) {
  const { facets, totals } = activity;
  const m = messages(locale);
  const w = feedWords(locale);
  const me = activity.viewer.handle.toLowerCase();
  const names: string[] = [];
  if (state.q) names.push(`“${state.q}”`);
  for (const slug of state.projects) {
    names.push(facets.projects.find((p) => p.slug.toLowerCase() === slug)?.name ?? slug.toUpperCase());
  }
  for (const value of state.ws) {
    const ws = facets.workstreams.find((x) => x.value === value);
    names.push(ws ? (ws.name ?? m.feed.noWorkstream) : value);
  }
  for (const handle of state.people) {
    names.push(handle === me ? m.common.you : (facets.people.find((p) => p.handle.toLowerCase() === handle)?.name ?? handle));
  }
  for (const t of state.types) names.push(w.activityType[t]);
  for (const s of state.statuses) names.push(w.status[s]);

  return (
    <p className="active" aria-live="polite">
      <span>
        <TickNum value={totals.matching} /> {m.feed.of} {w.eventsText(totals.period)} ·{" "}
        {names.join(", ")}
      </span>
      <ToggleLink className="clear" href={activityUrl(cleared(state))} focusAfter=".asearch input[type=search]">
        {m.feed.clear}
      </ToggleLink>
    </p>
  );
}
