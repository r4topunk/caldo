import {
  CheckIcon,
  CircleSlashIcon,
  FilePenLineIcon,
  InboxIcon,
  type LucideIcon,
  MessageSquareTextIcon,
  MoveRightIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
} from "lucide-react";
import Link from "next/link";
import { type CSSProperties, Fragment, type ReactNode, ViewTransition } from "react";
import type { ActivityEvent, FeedCardEvent, Person, ProjectRef } from "@/contracts";
import { cn } from "@/lib/utils";
import {
  type Burst,
  FAMILIES,
  type Family,
  type Moment,
  type MomentTag,
  type TagIcon,
  type TimelineItem,
  familyCounts,
  isForViewer,
  itemMoments,
  momentDetail,
  momentTag,
  timelineItems,
} from "./activity-moments";
import { type ActivityState, activityUrl, toggle, withProjects } from "./activity-url";
import { type BurstCard, BurstCards, BurstItem } from "./burst-cards";
import { Phrase } from "./card-row";
import { FEED_TRANSITION } from "./density";
import { LinkChip } from "./link-chip";
import { Avatar, ProjectMark } from "./marks";
import { EventDetailText } from "./mention-text";
import { TickNum } from "./tick-num";
import { ToggleLink } from "./toggle-link";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { daysBetween, feedWords, type FeedWords } from "./words";

const TAG_ICONS: Record<TagIcon, LucideIcon> = {
  done: CheckIcon,
  doing: PlayIcon,
  wait: PauseIcon,
  request: InboxIcon,
  update: MessageSquareTextIcon,
  created: PlusIcon,
  edited: FilePenLineIcon,
  moved: MoveRightIcon,
  discarded: CircleSlashIcon,
};

/** Icon of each summary count. */
const FAMILY_ICONS: Record<Family, LucideIcon> = {
  done: CheckIcon,
  doing: PlayIcon,
  wait: PauseIcon,
  req: InboxIcon,
  neutral: MessageSquareTextIcon,
};

/**
 * Every change to the list runs inside a view transition tagged FEED_TRANSITION (filters, period,
 * density): rows that stay glide, new rows rise in, removed rows fade out
 * (DESIGN.md motion rule 1; the classes are in caldo.css). Other navigations (opening a card, the
 * browser's back) do not animate the list.
 */
const ROW_MOTION = {
  enter: { [FEED_TRANSITION]: "row-enter", default: "none" },
  exit: { [FEED_TRANSITION]: "row-exit", default: "none" },
  update: { [FEED_TRANSITION]: "row-move", default: "none" },
  share: { [FEED_TRANSITION]: "row-move", default: "none" },
  default: "none",
} as const;

function Moving({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ViewTransition name={name} {...ROW_MOTION}>
      {children}
    </ViewTransition>
  );
}

/** The outcome tag: the one place color lives, at the same x on every row. */
function Tag({ tag, viewer, label, locale }: { tag: MomentTag; viewer: string; label?: string; locale: Locale }) {
  const Icon = TAG_ICONS[tag.icon];
  const toViewer = tag.family === "req" && tag.to?.handle === viewer;
  return (
    <span className={cn("tag", `t-${tag.family}`, toViewer && "me")}>
      <Icon className="ic" aria-hidden="true" />
      <span>
        {label ?? tag.label}
        {tag.to ? <> → {toViewer ? messages(locale).common.you : tag.to.name}</> : null}
      </span>
    </span>
  );
}

type Toggles = {
  state: ActivityState;
  viewer: string;
  locale: Locale;
};

/** The person who acted: avatar and name, a link that toggles that person's filter. */
function PersonToggle({ person, state, viewer, locale }: Toggles & { person: Person }) {
  const m = messages(locale);
  const handle = person.handle.toLowerCase();
  const on = state.people.includes(handle);
  const name = person.handle === viewer ? m.common.you : person.name;
  return (
    <ToggleLink
      href={activityUrl({ ...state, people: toggle(state.people, handle) })}
      className="nmlink"
      title={on ? m.feed.unfilter(name) : m.feed.filter(name)}
    >
      <Avatar person={person} viewer={viewer} locale={locale} decorative />
      <span className="nm">{name}</span>
    </ToggleLink>
  );
}

/** A project mark that toggles that project's filter. */
function ProjectToggle({
  project,
  state,
  locale,
}: {
  project: Pick<ProjectRef, "slug" | "name" | "icon_url">;
  state: ActivityState;
  locale: Locale;
}) {
  const m = messages(locale).feed;
  const slug = project.slug.toLowerCase();
  const on = state.projects.includes(slug);
  const title = on ? m.unfilter(project.name) : m.filter(project.name);
  return (
    <ToggleLink
      href={activityUrl(withProjects(state, toggle(state.projects, slug)))}
      className="pmlink"
      title={title}
      aria-label={title}
    >
      <ProjectMark project={project} />
    </ToggleLink>
  );
}

/** Left column: the tag, then avatar, name and "· time" (stacked when comfortable). */
function Meta({
  tag,
  tagLabel,
  newest,
  actor,
  timezone,
  ...toggles
}: Toggles & { tag: MomentTag; tagLabel?: string; newest: FeedCardEvent; actor: Person; timezone: string }) {
  const w = feedWords(toggles.locale);
  const late = w.recordedLateText(newest, timezone);
  return (
    <div className="meta">
      <Tag tag={tag} viewer={toggles.viewer} label={tagLabel} locale={toggles.locale} />
      <span className="pw">
        <PersonToggle person={actor} {...toggles} />
        <time dateTime={newest.at} title={late ?? `${messages(toggles.locale).common.via} ${newest.client}`}>
          {w.eventTime(newest, timezone, false)}
        </time>
      </span>
    </div>
  );
}

/**
 * One moment of the timeline (activity-moments.ts), DESIGN.md "Row": the outcome tag and who/when
 * on the left; on the right the project mark and card title (the ref is the link's title), the
 * phrase for edits ("· mudou o prazo"), the latest update text (or the headline's own detail)
 * clamped, the moment's links and "+N registros antes". No hooks: rendered on the server and by
 * the infinite scroll on the client.
 */
function MomentRow({
  moment,
  fresh,
  index,
  timezone,
  ...toggles
}: Toggles & { moment: Moment; fresh: boolean; index: number; timezone: string }) {
  const { headline, earlierUpdates, links } = moment;
  const { viewer, locale } = toggles;
  const w = feedWords(locale);
  const e = headline.entry;
  const newest = moment.events[0].entry;
  const tag = momentTag(e, w);
  const detail = momentDetail(moment, w);
  const late = w.recordedLateText(newest, timezone);
  const extra = earlierUpdates > 0 ? w.earlierText(earlierUpdates) : null;
  const edited = tag.family === "neutral" && tag.icon === "edited";
  return (
    <li
      className={cn(
        "ev",
        tag.family === "neutral" && "lo",
        tag.icon === "discarded" && "disc",
        isForViewer(moment, viewer) && "for-you",
        fresh && "unseen",
      )}
      style={{ "--i": index } as CSSProperties}
    >
      <Meta tag={tag} newest={newest} actor={e.actor} timezone={timezone} {...toggles} />
      <div className="bd">
        <p className="ln">
          <ProjectToggle project={headline.project} state={toggles.state} locale={locale} />
          <Link href={`/c/${headline.ref}`} className="tt" title={headline.ref}>
            {headline.card_title}
          </Link>
          <span className={cn("by", edited && "has-ph")}>
            ·{" "}
            <b>{e.actor.handle === viewer ? w.you : e.actor.name}</b>
            {edited ? (
              <em>
                {" "}
                <Phrase parts={w.eventPhrase(e)} viewer={viewer} locale={locale} />
              </em>
            ) : null}
          </span>
          {late ? <span className="late">· {late}</span> : null}
        </p>
        {detail ? (
          <p className="det">
            <EventDetailText kind={detail.kind} text={detail.text} viewer={viewer} />
          </p>
        ) : null}
        {links.length > 0 || extra ? (
          <div className="links">
            {links.map((l) => (
              <LinkChip key={l.url} chip={l} locale={locale} />
            ))}
            {extra ? (
              <Link href={`/c/${headline.ref}`} className="more">
                {extra}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Cards one person opened back to back: "N cards novos", then the cards (ref, title, owner) as a
 * short list; in compact density a click opens the row (burst-cards.tsx).
 */
function BurstRow({
  burst,
  fresh,
  index,
  timezone,
  ...toggles
}: Toggles & { burst: Burst; fresh: boolean; index: number; timezone: string }) {
  const { viewer, locale } = toggles;
  const w = feedWords(locale);
  const newest = burst.moments[0].events[0].entry;
  const projects = [...new Map(burst.moments.map((m) => [m.headline.project.slug, m.headline.project])).values()];
  const n = burst.moments.length;
  const cards: BurstCard[] = burst.moments.map(({ headline: h }) => ({
    id: h.id,
    ref: h.ref,
    title: h.card_title,
    owner: h.card_owner,
  }));
  const tag: MomentTag = { family: "neutral", icon: "created", label: w.burstText(n) };
  return (
    <BurstItem label={w.burstText(n)} fresh={fresh} index={index}>
      <Meta tag={tag} newest={newest} actor={newest.actor} timezone={timezone} {...toggles} />
      <div className="bd">
        <p className="ln">
          {projects.map((p) => (
            <span key={p.slug} className="proj">
              <ProjectToggle project={p} state={toggles.state} locale={locale} />
              <span className="tt">{p.name}</span>
            </span>
          ))}
          <span className="by">
            · <b>{newest.actor.handle === viewer ? w.you : newest.actor.name}</b>
          </span>
        </p>
        <BurstCards cards={cards} viewer={viewer} locale={locale} />
      </div>
    </BurstItem>
  );
}

/** Events grouped by the local day they happened, newest first. */
export function groupByDay(events: ActivityEvent[]): { day: string; events: ActivityEvent[] }[] {
  const groups: { day: string; events: ActivityEvent[] }[] = [];
  for (const event of events) {
    const last = groups[groups.length - 1];
    if (last && last.day === event.entry.on) last.events.push(event);
    else groups.push({ day: event.entry.on, events: [event] });
  }
  return groups;
}

/** Newest recorded instant and actor of a timeline item. */
function itemHead(item: TimelineItem): FeedCardEvent {
  return item.kind === "burst" ? item.moments[0].events[0].entry : item.events[0].entry;
}

const itemKey = (item: TimelineItem) => (item.kind === "burst" ? item.moments[0].headline.id : item.headline.id);

/** Day heading: "Hoje" / "Ontem" / "quinta, 12/11", then the date (for Hoje, Ontem) and the count. */
function DayHead({ day, today, moments, w }: { day: string; today: string; moments: number; w: FeedWords }) {
  const recent = daysBetween(day, today) <= 1;
  return (
    <div className="dh">
      <h2>{w.dayHeading(day, today)}</h2>
      <span>
        {recent ? `${w.dayDate(day)} · ` : null}
        {w.momentsText(moments)}
      </span>
    </div>
  );
}

/** One count per outcome family in its fill; neutral events fold into "registros e edições". */
function DaySummary({ moments, viewer, w }: { moments: Moment[]; viewer: string; w: FeedWords }) {
  const counts = familyCounts(moments, viewer);
  return (
    <p className="sum">
      {FAMILIES.filter((f) => counts[f] > 0).map((f) => {
        const Icon = FAMILY_ICONS[f];
        const n = counts[f];
        return (
          <span key={f} className={cn("cnt", `t-${f}`)}>
            <Icon className="ic" aria-hidden="true" />
            <TickNum value={n} />
            {w.familySummary[f][n === 1 ? 0 : 1]}
            {f === "req" && counts.reqForViewer > 0 ? ` · ${w.forYouText(counts.reqForViewer)}` : null}
          </span>
        );
      })}
    </p>
  );
}

/**
 * Day sections of the timeline: heading, summary, then the moments and bursts. With `seenAt` (the viewer's "visto até aqui"), items recorded
 * after it by someone else are marked unseen, and a "Visto até aqui" line goes above the first item
 * already seen when unseen ones sit above it. `state` makes the project marks and people in the
 * rows toggle their filter.
 */
export function ActivityDays({
  events,
  viewer,
  timezone,
  today,
  seenAt,
  state,
  locale,
}: {
  events: ActivityEvent[];
  viewer: string;
  timezone: string;
  today: string;
  seenAt?: string | null;
  state: ActivityState;
  locale: Locale;
}) {
  const w = feedWords(locale);
  const seen = seenAt ? Date.parse(seenAt) : null;
  const days = groupByDay(events).map((g) => ({ day: g.day, items: timelineItems(g.events) }));
  const isNew = (item: TimelineItem) => {
    const head = itemHead(item);
    return seen !== null && Date.parse(head.at) > seen && head.actor.handle !== viewer;
  };
  let lineBefore: TimelineItem | null = null;
  if (seen !== null) {
    let newAbove = false;
    for (const item of days.flatMap((d) => d.items)) {
      if (Date.parse(itemHead(item).at) <= seen) {
        if (newAbove) lineBefore = item;
        break;
      }
      newAbove ||= isNew(item);
    }
  }
  let index = 0;
  return (
    <>
      {days.map((g) => {
        const moments = itemMoments(g.items);
        return (
          <section className="evday" key={g.day}>
            <Moving name={`dh-${g.day}`}>
              <DayHead day={g.day} today={today} moments={moments.length} w={w} />
            </Moving>
            <Moving name={`sum-${g.day}`}>
              <DaySummary moments={moments} viewer={viewer} w={w} />
            </Moving>
            <ol className="evs">
              {g.items.map((item) => {
                const key = itemKey(item);
                const fresh = isNew(item);
                const i = index++;
                const props = { fresh, index: i, timezone, viewer, state, locale };
                return (
                  <Fragment key={key}>
                    {item === lineBefore ? (
                      <Moving name="seen-line">
                        <li className="seen" role="separator">
                          <span>{messages(locale).feed.seen}</span>
                        </li>
                      </Moving>
                    ) : null}
                    <Moving name={`m-${key}`}>
                      {item.kind === "burst" ? <BurstRow burst={item} {...props} /> : <MomentRow moment={item} {...props} />}
                    </Moving>
                  </Fragment>
                );
              })}
            </ol>
          </section>
        );
      })}
    </>
  );
}
