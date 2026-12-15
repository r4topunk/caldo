import Link from "next/link";
import type { ReactNode } from "react";
import type { ProjectOpenCard, ProjectPageResponse } from "@/contracts";
import { CardRow } from "@/components/feed/card-row";
import { feedUrl } from "@/components/feed/feed-url";
import { LinkChip } from "@/components/feed/link-chip";
import { AgentBadge, Avatar, AvatarStack, PersonName, ProjectMark } from "@/components/feed/marks";
import { RefText } from "@/components/feed/ref-text";
import { StatusMark } from "@/components/feed/status-mark";
import { relativeTime } from "@/components/feed/format";
import { describeLink } from "@/domain/link";
import { feedWords, localParts } from "@/components/feed/words";
import { Group, OpenCardRow, PageHead, TableShell, Tabs } from "@/components/ui-caldo";
import { PROJECT_DONE_WEEKS_DEFAULT, PROJECT_OPEN_GROUPS } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { cn } from "@/lib/utils";
import type { ObjectiveOutcome } from "@/domain/objective";
import { projectWords, shortObjectiveRef } from "./words";

type Query = Record<string, string | string[] | undefined>;
type L = { locale: Locale };

/** The Projeto screen for one URL state (app-v3.html `data-screen="proj"`). */
export function ProjectView({
  data,
  query,
  now,
  locale,
}: {
  data: ProjectPageResponse;
  query: Query;
  now: Date;
  locale: Locale;
}) {
  const w = projectWords(locale);
  const pathname = `/p/${data.project.slug.toLowerCase()}`;
  const viewer = data.viewer.handle;
  const leads = w.leadsText(data.members);
  return (
    <>
      <PageHead
        mark={<ProjectMark project={data.project} size="lg" />}
        title={data.project.name}
        sub={`${w.headSub(data.open_count, data.done_this_week)}${data.project.archived ? w.ui.archived : ""}`}
        end={
          <>
            {data.members.length > 0 ? (
              <AvatarStack people={data.members.map((m) => m.person)} viewer={viewer} locale={locale} />
            ) : null}
            {leads ? <span className="mut">{leads}</span> : null}
          </>
        }
      />
      <ObjectivesBlock data={data} pathname={pathname} query={query} locale={locale} />
      <Tabs
        label={w.ui.sections}
        pathname={pathname}
        query={query}
        current={data.tab}
        tabs={[
          { key: "open", label: w.ui.open, count: data.open_count },
          { key: "done", label: w.ui.done, count: data.done_count },
          { key: "activity", label: w.ui.activity },
          { key: "people", label: w.ui.people, count: data.members.length },
          ...(data.objectives.closed_count > 0 || data.tab === "objectives"
            ? [{ key: "objectives", label: w.ui.closedObjectives, count: data.objectives.closed_count }]
            : []),
        ]}
      />
      {data.tab === "open" || data.tab === "done" ? (
        <>
          <WorkstreamBar data={data} pathname={pathname} query={query} locale={locale} />
          <ObjectiveBar data={data} pathname={pathname} query={query} locale={locale} />
        </>
      ) : null}
      {data.tab === "open" ? <OpenTab data={data} now={now} locale={locale} /> : null}
      {data.tab === "done" ? <DoneTab data={data} pathname={pathname} query={query} locale={locale} /> : null}
      {data.tab === "activity" ? <ActivityTab data={data} pathname={pathname} query={query} locale={locale} /> : null}
      {data.tab === "people" ? <PeopleTab data={data} locale={locale} /> : null}
      {data.tab === "objectives" ? <ClosedObjectivesTab data={data} locale={locale} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- objectives

/**
 * Link to the open or done tab filtered by an objective (a ref, or "none"); null clears the filter.
 * Other tabs do not filter, so the link goes to the open tab from them.
 */
function objectiveFilterHref(data: ProjectPageResponse, pathname: string, query: Query, value: string | null): string {
  const keep = data.tab === "open" || data.tab === "done" ? query : { ...query, tab: undefined };
  return withParam(pathname, keep, "objective", value);
}

/**
 * "Objetivos · dezembro" (named after the active objectives' period) above the tabs, only while the project has active objectives: ref, title,
 * owner, reference counts ("3 feitos · 1 aberto"), "parado há N dias", the measure; then "Sem
 * objetivo". No progress bar or percentage: the owner gives the verdict.
 */
function ObjectivesBlock({
  data,
  pathname,
  query,
  locale,
}: { data: ProjectPageResponse; pathname: string; query: Query } & L) {
  const { active, without_objective: none } = data.objectives;
  if (active.length === 0) return null;
  const w = projectWords(locale);
  const viewer = data.viewer.handle;
  return (
    <section className="prj-obj" aria-labelledby="prj-obj-h">
      <h2 className="grp-h" id="prj-obj-h">
        {w.objectivesTitle(active)}
      </h2>
      <ul className="panel prj-obj-l">
        {active.map((o) => (
          <li key={o.ref} id={`objetivo-${o.ref.toLowerCase()}`} className="prj-obj-i">
            <span className="t">
              <Link
                href={objectiveFilterHref(data, pathname, query, data.objective_filter === o.ref ? null : o.ref)}
                className="ref"
                aria-pressed={data.objective_filter === o.ref}
                scroll={false}
                title={o.ref}
              >
                {shortObjectiveRef(o.ref)}
              </Link>{" "}
              {o.title}
            </span>
            <span className="who-l">
              <Avatar person={o.owner} viewer={viewer} locale={locale} decorative />
              <PersonName person={o.owner} viewer={viewer} locale={locale} />
            </span>
            <span className="meta">
              {w.objectiveCounts(o.done_count, o.open_count)}
              {o.stalled ? <span className="stale">{w.stalledFor(o.idle_days)}</span> : null}
            </span>
            <p className="fact mut">
              {w.ui.measure} <RefText text={o.measure} />
            </p>
          </li>
        ))}
      </ul>
      <p className="note prj-obj-none">
        <Link
          href={objectiveFilterHref(data, pathname, query, data.objective_filter === "none" ? null : "none")}
          aria-pressed={data.objective_filter === "none"}
          scroll={false}
        >
          {w.ui.withoutObjective} <b>{none.open_count}</b>
        </Link>
        {none.done_count > 0 ? <span> · {w.ui.doneRecently(none.done_count)}</span> : null}
      </p>
    </section>
  );
}

/** "Todos | O1 | O2 | Sem objetivo": the objective filter, like the workstream one. */
function ObjectiveBar({
  data,
  pathname,
  query,
  locale,
}: { data: ProjectPageResponse; pathname: string; query: Query } & L) {
  const refs = data.objectives.active.map((o) => o.ref);
  const current = data.objective_filter;
  if (current && current !== "none" && !refs.includes(current)) refs.push(current);
  if (refs.length === 0) return null;
  const ui = projectWords(locale).ui;
  return (
    <nav className="seg prj-ws" aria-label={ui.filterObjective}>
      <Link href={withParam(pathname, query, "objective", null)} aria-pressed={current === null} scroll={false}>
        {ui.allObjectives}
      </Link>
      {refs.map((ref) => (
        <Link
          key={ref}
          href={withParam(pathname, query, "objective", ref)}
          aria-pressed={current === ref}
          scroll={false}
          title={ref}
        >
          {shortObjectiveRef(ref)}
        </Link>
      ))}
      <Link href={withParam(pathname, query, "objective", "none")} aria-pressed={current === "none"} scroll={false}>
        {ui.noObjective}
      </Link>
    </nav>
  );
}

const OUTCOME_CHIP: Record<ObjectiveOutcome, string> = {
  met: "st-done",
  partial: "st-waiting",
  missed: "st-discarded",
  dropped: "st-discarded",
};

/** "Objetivos fechados": period, verdict chip, the owner's sentence, the link and the linked cards. */
function ClosedObjectivesTab({ data, locale }: { data: Extract<ProjectPageResponse, { tab: "objectives" }> } & L) {
  const w = projectWords(locale);
  const f = feedWords(locale);
  const viewer = data.viewer.handle;
  if (data.closed.length === 0) return <div className="empty">{w.ui.noneClosed}</div>;
  return (
    <>
      {data.closed.map((o) => (
        <section
          key={o.ref}
          id={`objetivo-${o.ref.toLowerCase()}`}
          className="grp prj-obj-c"
          aria-labelledby={`h-${o.ref.toLowerCase()}`}
        >
          <h2 className="grp-h" id={`h-${o.ref.toLowerCase()}`}>
            <span className="ref">{o.ref}</span> {o.title}
            {o.outcome ? <span className={cn("chip", OUTCOME_CHIP[o.outcome])}>{w.outcome[o.outcome]}</span> : null}
            <span className="end">{w.objectivePeriod(o.period_start, o.period_end)}</span>
          </h2>
          <div className="panel pad">
            {o.close_note ? (
              <p className="prj-obj-note">
                <RefText text={o.close_note} />
              </p>
            ) : null}
            <p className="note">
              {w.ui.measure} <RefText text={o.measure} />
            </p>
            <p className="note prj-obj-by">
              <Avatar person={o.owner} viewer={viewer} locale={locale} decorative />
              <PersonName person={o.owner} viewer={viewer} locale={locale} />
              {o.closed_at ? (
                <span>
                  {" · "}
                  {w.ui.closedBy}{" "}
                  {o.closed_by ? <PersonName person={o.closed_by} viewer={viewer} locale={locale} /> : null}{" "}
                  <time dateTime={o.closed_at}>{f.shortDate(localParts(o.closed_at, data.timezone).day)}</time>
                </span>
              ) : null}
            </p>
            {o.close_link && safeLink(o.close_link) ? (
              <div className="chips">
                <LinkChip chip={{ url: o.close_link, ...describeLink(o.close_link), evidence: true }} locale={locale} />
              </div>
            ) : null}
            {o.cards.length > 0 ? (
              <ul className="cards" aria-label={w.ui.cardsOf(o.ref)}>
                {o.cards.map((c) => (
                  <OpenCardRow
                    key={c.ref}
                    cardRef={c.ref}
                    title={c.title}
                    small
                    mark={<StatusMark outcome={c.status} />}
                    meta={
                      c.done_at ? (
                        <time dateTime={c.done_at}>{f.shortDate(localParts(c.done_at, data.timezone).day)}</time>
                      ) : (
                        f.status[c.status]
                      )
                    }
                  />
                ))}
              </ul>
            ) : (
              <p className="note">{w.ui.noCards}</p>
            )}
          </div>
        </section>
      ))}
    </>
  );
}

const safeLink = (url: string) => /^https?:\/\/\S+$/i.test(url.trim());

// ---------------------------------------------------------------- workstreams

/** "Todas | Portal 5 | Site 1": the workstream ("frente") filter, only when the project has any. */
function WorkstreamBar({
  data,
  pathname,
  query,
  locale,
}: { data: ProjectPageResponse; pathname: string; query: Query } & L) {
  if (data.workstreams.length === 0) return null;
  const ui = projectWords(locale).ui;
  const current = data.workstream?.slug ?? null;
  return (
    <nav className="seg prj-ws" aria-label={ui.workstreams}>
      <Link href={withParam(pathname, query, "workstream", null)} aria-pressed={current === null} scroll={false}>
        {ui.all}
      </Link>
      {data.workstreams.map((w) => (
        <Link
          key={w.slug}
          href={withParam(pathname, query, "workstream", w.slug)}
          aria-pressed={current === w.slug}
          scroll={false}
        >
          {w.name} <b>{w.open_count}</b>
        </Link>
      ))}
    </nav>
  );
}

/** The row label: the card's workstream, left out while the list is already filtered by one. */
const rowTag = (data: ProjectPageResponse, ws: { name: string } | null) => (data.workstream ? null : ws?.name);

// ---------------------------------------------------------------- open

function OpenTab({ data, now, locale }: { data: Extract<ProjectPageResponse, { tab: "open" }>; now: Date } & L) {
  const w = projectWords(locale);
  const alerts = w.alertSummary(data.overdue_count, data.stale_count);
  if (data.open_count === 0) {
    return <div className="empty">{w.ui.nothingOpen}</div>;
  }
  if (data.groups.length === 0) {
    return <div className="empty">{data.objective_filter ? w.ui.nothingOpenObjective : w.ui.nothingOpenWorkstream}</div>;
  }
  return (
    <>
      <div className="stat">
        {PROJECT_OPEN_GROUPS.map((s) => (
          <span key={s}>
            <StatusMark outcome={s} />
            <b>{data.counts[s]}</b> {w.stat[s]}
          </span>
        ))}
        {alerts ? (
          <span className="end">
            <span className="stale">{alerts}</span>
          </span>
        ) : null}
      </div>
      {data.groups.map((g) => (
        <Group key={g.status} status={g.status} count={g.cards.length} locale={locale}>
          {g.cards.map((c) => (
            <OpenCardRow
              key={c.ref}
              cardRef={c.ref}
              title={c.title}
              tag={rowTag(data, c.workstream)}
              mark={
                c.owner ? (
                  <Avatar person={c.owner} viewer={data.viewer.handle} locale={locale} />
                ) : (
                  <StatusMark outcome={c.status} />
                )
              }
              meta={<OpenMeta card={c} data={data} now={now} locale={locale} />}
              fact={<OpenFact card={c} locale={locale} />}
            />
          ))}
        </Group>
      ))}
    </>
  );
}

function OpenMeta({
  card,
  data,
  now,
  locale,
}: {
  card: ProjectOpenCard;
  data: Extract<ProjectPageResponse, { tab: "open" }>;
  now: Date;
} & L): ReactNode {
  const w = projectWords(locale);
  const f = feedWords(locale);
  const s = card.signal;
  switch (s.kind) {
    case "overdue":
      return <span className="over">{f.overdueShort(s.days)}</span>;
    case "stale":
      return <span className="stale">{f.staleText(s.idle_business_days)}</span>;
    case "recheck":
      return w.ui.lookOn(f.dayMonth(s.recheck_on));
    case "due": {
      const due = w.dueText(s.due_on, data.today);
      return due.late ? <span className="stale">{due.text}</span> : due.text;
    }
    case "asked":
      return (
        <>
          <Avatar person={s.by} viewer={data.viewer.handle} locale={locale} />
          {w.askedShort(localParts(s.at, data.timezone).day, data.today)}
        </>
      );
    case "age":
      return <time dateTime={s.at}>{relativeTime(s.at, now, locale)}</time>;
  }
}

function OpenFact({ card, locale }: { card: ProjectOpenCard } & L): ReactNode {
  const ui = projectWords(locale).ui;
  if (card.status === "doing" && card.done_when) {
    return (
      <>
        {ui.doneWhen}{" "}
        <span className="tx">
          <RefText text={card.done_when} />
        </span>
      </>
    );
  }
  if (card.status === "waiting" && card.waiting_for) {
    return (
      <>
        {ui.waits}{" "}
        <span className="tx">
          <RefText text={card.waiting_for} />
        </span>
      </>
    );
  }
  return null;
}

// ---------------------------------------------------------------- done

function withParam(pathname: string, query: Query, key: string, value: string | null): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (k === key || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) qs.append(k, one);
  }
  if (value !== null) qs.set(key, value);
  const s = qs.toString();
  return s ? `${pathname}?${s}` : pathname;
}

function DoneTab({
  data,
  pathname,
  query,
  locale,
}: {
  data: Extract<ProjectPageResponse, { tab: "done" }>;
  pathname: string;
  query: Query;
} & L) {
  const w = projectWords(locale);
  const f = feedWords(locale);
  const more = data.more ? (
    <p className="note prj-more">
      <Link href={withParam(pathname, query, "weeks", String(data.weeks + PROJECT_DONE_WEEKS_DEFAULT))} scroll={false}>
        {w.ui.moreWeeks(PROJECT_DONE_WEEKS_DEFAULT)}
      </Link>
    </p>
  ) : null;
  if (data.groups.length === 0) {
    return (
      <>
        <div className="empty">{data.weeks === 1 ? w.ui.noneDoneWeek : w.ui.noneDoneWeeks(data.weeks)}</div>
        {more}
      </>
    );
  }
  return (
    <>
      {data.groups.map((g) => {
        const label = w.weekLabel(g.from, g.to, data.today);
        return (
          <Group key={g.from} label={label} count={g.cards.length} locale={locale}>
            {g.cards.map((c) => (
              <OpenCardRow
                key={c.ref}
                cardRef={c.ref}
                title={c.title}
                tag={rowTag(data, c.workstream)}
                mark={
                  c.owner ? (
                    <Avatar person={c.owner} viewer={data.viewer.handle} locale={locale} />
                  ) : (
                    <StatusMark outcome="done" />
                  )
                }
                meta={<time dateTime={c.done_at}>{f.shortDate(localParts(c.done_at, data.timezone).day)}</time>}
                fact={
                  <>
                    <span className="st s-done">{w.ui.doneWord}</span>
                    {c.size ? `, ${f.size[c.size].toLowerCase()}.` : "."}{" "}
                    {c.evidence ? (
                      <span className="tx">
                        <RefText text={c.evidence} />
                      </span>
                    ) : null}
                    {c.link ? <LinkChip chip={c.link} locale={locale} /> : null}
                  </>
                }
              />
            ))}
          </Group>
        );
      })}
      {more}
    </>
  );
}

// ---------------------------------------------------------------- activity

function ActivityTab({
  data,
  pathname,
  query,
  locale,
}: {
  data: Extract<ProjectPageResponse, { tab: "activity" }>;
  pathname: string;
  query: Query;
} & L) {
  const ui = projectWords(locale).ui;
  const week = data.period === "week";
  const slug = data.project.slug.toLowerCase();
  return (
    <>
      <div className="stat">
        <span className="seg prj-seg" role="group" aria-label={ui.period}>
          <Link href={withParam(pathname, query, "period", "day")} aria-pressed={!week} scroll={false}>
            {ui.today}
          </Link>
          <Link href={withParam(pathname, query, "period", null)} aria-pressed={week} scroll={false}>
            {ui.week}
          </Link>
        </span>
        <span className="end">
          <Link className="prj-link" href={feedUrl({ period: data.period, projects: [slug], people: [] })}>
            {ui.openInActivity}
          </Link>
        </span>
      </div>
      {data.feed ? (
        <ul className="cards prj-feed">
          {data.feed.cards.map((c) => (
            <CardRow
              key={c.ref}
              card={c}
              viewer={data.viewer.handle}
              timezone={data.timezone}
              week={week}
              locale={locale}
            />
          ))}
        </ul>
      ) : (
        <div className="empty">{ui.noneMoved(week)}</div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- people

function PeopleTab({ data, locale }: { data: Extract<ProjectPageResponse, { tab: "people" }> } & L) {
  const w = projectWords(locale);
  if (data.members.length === 0) {
    return <div className="empty">{w.ui.nobody}</div>;
  }
  const viewer = data.viewer.handle;
  return (
    <>
      <TableShell
        label={w.ui.peopleOf(data.project.name)}
        columns={[{ label: w.ui.person }, { label: w.ui.roleCol }, { label: w.ui.open, className: "num" }]}
      >
        {data.members.map((m) => (
          <tr key={m.person.handle}>
            <td className="t">
              <Avatar person={m.person} viewer={viewer} locale={locale} decorative />
              <Link href={`/u/${m.person.handle}`}>{m.person.name}</Link>
              <AgentBadge person={m.person} locale={locale} />
              {m.person.handle === viewer ? <span className="mut">{w.ui.you}</span> : null}
            </td>
            <td>
              <span className="role">{w.role[m.role]}</span>
            </td>
            <td className={cn("num", m.open_count === 0 && "mut")}>{m.open_count}</td>
          </tr>
        ))}
      </TableShell>
      <p className="note">{w.ui.rolesNote}</p>
    </>
  );
}

// ---------------------------------------------------------------- loading

export function ProjectSkeleton({ locale }: { locale: Locale }) {
  return (
    <div aria-busy="true">
      <p role="status" className="vh">
        {projectWords(locale).ui.loading}
      </p>
      <div aria-hidden="true">
        <div className="head">
          <span className="sk" style={{ width: 200, height: 24, margin: "3px 0" }} />
        </div>
        <span className="sk" style={{ width: "50%", height: 12, marginTop: 24 }} />
        <span className="sk" style={{ width: "100%", height: 120, marginTop: 24 }} />
      </div>
    </div>
  );
}
