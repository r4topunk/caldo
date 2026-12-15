import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { ProjectFeedResponse } from "@/contracts";
import { cn } from "@/lib/utils";
import { CardRow } from "./card-row";
import { type FeedState, feedUrl, stepDates, toggled, withPeriod } from "./feed-url";
import { Avatar, AvatarStack, ProjectMark, personLabel } from "./marks";
import { ToggleLink } from "./toggle-link";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { daysBetween, feedWords } from "./words";

/**
 * Atividade, the whole /feed screen for one URL state (feed-v2.html, app-v3.html "Atividade"):
 * the period with day stepping, the filters, the cards by project. `today` is the organization's
 * local day; stepping never goes past it.
 */
export function FeedView({
  feed,
  state,
  today,
  viewToggle,
  locale,
}: {
  feed: ProjectFeedResponse;
  state: FeedState;
  today: string;
  /** "Linha do tempo | Por card", shown in the head. */
  viewToggle?: ReactNode;
  locale: Locale;
}) {
  const m = messages(locale);
  const v = m.feedView;
  const viewer = feed.viewer.handle;
  const week = feed.period === "week";
  const cardCount = feed.projects.reduce((n, p) => n + p.cards.length, 0);
  const filtered = state.projects.length > 0 || state.people.length > 0;
  const current = feed.to >= today;
  const when = week ? (current ? v.when.thisWeek : v.when.thatWeek) : current ? v.when.today : v.when.thatDay;
  return (
    <>
      <PageHead feed={feed} state={state} cards={cardCount} today={today} viewToggle={viewToggle} locale={locale} />
      <FilterBar feed={feed} state={state} locale={locale} />
      {cardCount === 0 ? (
        filtered ? (
          <div className="empty">
            {v.nothingMovedFiltered(when)}
            <br />
            <ToggleLink
              className="act"
              href={feedUrl({ ...state, projects: [], people: [] })}
              focusAfter="[data-fp]"
            >
              {m.common.clearFilters}
            </ToggleLink>
          </div>
        ) : current ? (
          <FirstDay week={week} locale={locale} />
        ) : (
          <div className="empty">{v.nothingMoved(when)}</div>
        )
      ) : (
        feed.projects.map((p) => (
          <section className="proj" key={p.id} aria-labelledby={`p-${p.slug}`}>
            <div className="proj-h">
              <ProjectMark project={p} size="lg" />
              <h2 id={`p-${p.slug}`}>
                <Link href={`/p/${p.slug.toLowerCase()}`}>{p.name}</Link>
              </h2>
              <span className="sum">{feedWords(locale).summaryText(p.summary)}</span>
              <AvatarStack people={p.people} viewer={viewer} locale={locale} />
            </div>
            <ul className="cards">
              {p.cards.map((c) => (
                <CardRow key={c.ref} card={c} viewer={viewer} timezone={feed.timezone} week={week} locale={locale} />
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

function PageHead({
  feed,
  state,
  cards,
  today,
  viewToggle,
  locale,
}: {
  feed: ProjectFeedResponse;
  state: FeedState;
  cards: number;
  today: string;
  viewToggle?: ReactNode;
  locale: Locale;
}) {
  const m = messages(locale);
  const w = feedWords(locale);
  const week = feed.period === "week";
  const projects = feed.projects.length;
  const when = week ? w.rangeText(feed.from, feed.to) : w.longDate(feed.to);
  const count = cards ? m.feedView.count(cards, projects) : "";
  return (
    <div className="head">
      <h1>{m.feed.title}</h1>
      <span className="sub">
        {when}
        {count}
      </span>
      <div className="end">
        {viewToggle}
        <Stepper feed={feed} state={state} today={today} locale={locale} />
        <div className="seg" role="group" aria-label={m.feed.period}>
          <ToggleLink href={feedUrl(withPeriod(state, "day", today))} pressed={!week}>
            {m.feedView.day}
          </ToggleLink>
          <ToggleLink href={feedUrl(withPeriod(state, "week", today))} pressed={week}>
            {m.feedView.week}
          </ToggleLink>
        </div>
      </div>
    </div>
  );
}

/** Short name of the period shown between the arrows: "hoje", "ontem", "esta semana"... */
function periodLabel(week: boolean, from: string, to: string, today: string, locale: Locale): string {
  const v = messages(locale).feedView;
  if (!week) {
    const ago = daysBetween(to, today);
    return ago <= 0 ? v.today : ago === 1 ? v.yesterday : feedWords(locale).shortDate(to);
  }
  const weeks = Math.round(daysBetween(from, today) / 7);
  if (weeks <= 0) return v.thisWeek;
  if (weeks === 1) return v.lastWeek;
  return v.weeksAgo(weeks);
}

/** Previous / next period. The next arrow is disabled on the current period. */
function Stepper({
  feed,
  state,
  today,
  locale,
}: {
  feed: ProjectFeedResponse;
  state: FeedState;
  today: string;
  locale: Locale;
}) {
  const v = messages(locale).feedView;
  const week = feed.period === "week";
  const { prev, next } = stepDates(feed.period, feed.to, today);
  const prevLabel = week ? v.prevWeek : v.prevDay;
  const nextLabel = week ? v.nextWeek : v.nextDay;
  return (
    <span className="step">
      <ToggleLink href={feedUrl({ ...state, date: prev })} aria-label={prevLabel} title={prevLabel}>
        <ChevronLeftIcon className="g" aria-hidden="true" />
      </ToggleLink>
      <span aria-live="polite">{periodLabel(week, feed.from, feed.to, today, locale)}</span>
      {next === null ? (
        <span aria-disabled="true" role="link" aria-label={nextLabel} title={nextLabel}>
          <ChevronRightIcon className="g" aria-hidden="true" />
        </span>
      ) : (
        <ToggleLink href={feedUrl({ ...state, date: next })} aria-label={nextLabel} title={nextLabel}>
          <ChevronRightIcon className="g" aria-hidden="true" />
        </ToggleLink>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- filters

function FilterBar({ feed, state, locale }: { feed: ProjectFeedResponse; state: FeedState; locale: Locale }) {
  const m = messages(locale);
  const viewer = feed.viewer;
  const some = state.projects.length > 0 || state.people.length > 0;
  const people = [
    ...feed.filters.people.filter((p) => p.handle === viewer.handle),
    ...feed.filters.people.filter((p) => p.handle !== viewer.handle),
  ];
  return (
    <div className={cn("filters", some && "some")}>
      <div className="fgroup" role="group" aria-labelledby="f-projects">
        <span className="flabel" id="f-projects">
          {m.feedView.projects}
        </span>
        {feed.filters.projects.map((p) => {
          const slug = p.slug.toLowerCase();
          return (
            <ToggleLink
              key={p.id}
              className="tog p"
              data-fp={slug}
              href={feedUrl({ ...state, projects: toggled(state.projects, slug) })}
              pressed={state.projects.includes(slug)}
              aria-label={m.feedView.filterBy(p.name)}
            >
              <ProjectMark project={p} />
              {p.name}
            </ToggleLink>
          );
        })}
      </div>
      <div className="fgroup" role="group" aria-labelledby="f-people">
        <span className="flabel" id="f-people">
          {m.feedView.people}
        </span>
        {people.map((p) => {
          const handle = p.handle.toLowerCase();
          const label = personLabel(p, locale, viewer.handle);
          return (
            <ToggleLink
              key={p.handle}
              className="tog"
              data-fw={handle}
              href={feedUrl({ ...state, people: toggled(state.people, handle) })}
              pressed={state.people.includes(handle)}
              aria-label={m.feedView.filterBy(label)}
              title={label}
            >
              <Avatar person={p} viewer={viewer.handle} locale={locale} decorative />
            </ToggleLink>
          );
        })}
      </div>
      {some ? (
        <ToggleLink
          className="clear"
          href={feedUrl({ ...state, projects: [], people: [] })}
          focusAfter="[data-fp]"
        >
          {m.common.clearFilters}
        </ToggleLink>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- empty

/** No card moved and no filter is on: what to do on a first day. */
function FirstDay({ week, locale }: { week: boolean; locale: Locale }) {
  const v = messages(locale).feedView;
  return (
    <section className="first" aria-labelledby="first-h">
      <h2 id="first-h">{v.firstTitle(week)}</h2>
      <p>{v.firstIntro}</p>
      <ol>
        <li>
          {v.firstConnect} <Link href="/settings/agents">{v.agents}</Link>.
        </li>
        <li>
          {v.firstAsk} <code>/checkin</code> {v.firstAskEnd}
        </li>
      </ol>
      {week ? null : (
        <div className="acts">
          <ToggleLink className="clear" href={feedUrl({ period: "week", projects: [], people: [] })}>
            {v.seeWeek}
          </ToggleLink>
        </div>
      )}
    </section>
  );
}
