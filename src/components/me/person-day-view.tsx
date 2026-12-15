import { AtSignIcon, InboxIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { AttentionItem, DayCard, FollowedCard, Person, PersonDayResponse, RecordedEvent } from "@/contracts";
import { AgentBadge, Avatar, AvatarStack, PersonName, ProjectMark } from "@/components/feed/marks";
import { RefText } from "@/components/feed/ref-text";
import { StatusMark } from "@/components/feed/status-mark";
import { relativeTime } from "@/components/feed/format";
import { daysBetween, feedWords, localParts } from "@/components/feed/words";
import { Group, GroupHeader, OpenCardRow, PageHead, Panel, SayToAgent } from "@/components/ui-caldo";
import type { Locale } from "@/i18n/locale";
import { meWords } from "./words";

type L = { locale: Locale };

/**
 * A person's page (app-v3.html "Meu dia"): attention, open cards by status, then what they recorded
 * today and what they follow. On the viewer's own page it adds the check-in state and the
 * "Diga ao seu agente" bar, or `notice` in its place (Meu dia without a connected agent). `now` comes
 * from the caller so the relative times are of one instant.
 */
export function PersonDayView({
  data,
  now,
  notice,
  locale,
}: {
  data: PersonDayResponse;
  now: Date;
  notice?: ReactNode;
  locale: Locale;
}) {
  const w = feedWords(locale);
  const me = meWords(locale);
  const viewer = data.viewer.handle;
  const own = data.is_viewer;
  const { doing, waiting, todo } = data.open;
  const nothingOpen = doing.length + waiting.length + todo.length === 0;
  return (
    <>
      <PageHead
        title={
          own ? (
            me.ui.myDay
          ) : (
            <>
              {data.person.name}
              <AgentBadge person={data.person} locale={locale} />
            </>
          )
        }
        mark={own ? undefined : <Avatar person={data.person} viewer={viewer} locale={locale} size="lg" decorative />}
        sub={w.dayTitle(data.day)}
        end={own && data.check ? <span className="mut">{me.checkText(data.check, data.timezone)}</span> : undefined}
      />
      {own ? (notice ?? <SayToAgent phrases={me.ui.phrases} locale={locale} />) : null}
      <div className="cols">
        <div>
          <AttentionPanel data={data} locale={locale} />
          {doing.length > 0 ? (
            <Group status="doing" count={doing.length} locale={locale}>
              {doing.map((c) => (
                <DoingRow key={c.ref} c={c} now={now} locale={locale} />
              ))}
            </Group>
          ) : null}
          {waiting.length > 0 ? (
            <Group status="waiting" count={waiting.length} locale={locale}>
              {waiting.map((c) => (
                <WaitingRow key={c.ref} c={c} locale={locale} />
              ))}
            </Group>
          ) : null}
          {todo.length > 0 ? (
            <Group status="todo" label={me.ui.todo} count={todo.length} locale={locale}>
              {todo.map((c) => (
                <TodoRow key={c.ref} c={c} data={data} now={now} locale={locale} />
              ))}
            </Group>
          ) : null}
          {nothingOpen ? (
            <div className="empty">{own ? me.ui.nothingOpenMine : me.ui.nothingOpen(data.person.name)}</div>
          ) : null}
        </div>
        <aside aria-label={me.ui.sideLabel}>
          <Recorded data={data} locale={locale} />
          <Following items={data.following} viewer={viewer} timezone={data.timezone} now={now} locale={locale} />
        </aside>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- attention

function AttentionPanel({ data, locale }: { data: PersonDayResponse } & L) {
  if (data.attention.length === 0) return null;
  return (
    <Panel className="attn grp" title={meWords(locale).ui.attention} count={data.attention.length}>
      <ul>
        {data.attention.map((a) => (
          <li key={`${a.kind}-${a.ref}`}>
            <div className="what">
              {a.kind === "request" ? (
                <InboxIcon className="g lead req" aria-hidden="true" />
              ) : a.kind === "mention" ? (
                <AtSignIcon className="g lead req" aria-hidden="true" />
              ) : (
                <TriangleAlertIcon className="g lead" aria-hidden="true" />
              )}
              <ProjectMark project={a.project} named={locale} />
              <span>
                <Link className="ttl" href={`/c/${a.ref}`}>
                  {a.title}
                </Link>{" "}
                <span className="ref">{a.ref}</span>
              </span>
            </div>
            <div className="why">
              <AttentionWhy item={a} data={data} locale={locale} />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function AttentionWhy({ item, data, locale }: { item: AttentionItem; data: PersonDayResponse } & L) {
  const viewer = data.viewer.handle;
  const w = feedWords(locale);
  const ui = meWords(locale).ui;
  const target = data.is_viewer ? w.you : data.person.name;
  switch (item.kind) {
    case "overdue_wait":
      return (
        <>
          <span className="over">{w.overdueShort(item.days_overdue)}</span>
          {item.waiting_for ? (
            <span>
              <RefText text={item.waiting_for} />
            </span>
          ) : null}
          {item.owner && item.owner.handle !== data.person.handle ? (
            <Owner person={item.owner} viewer={viewer} locale={locale} />
          ) : null}
        </>
      );
    case "request":
      return (
        <>
          <Avatar person={item.from} viewer={viewer} locale={locale} decorative />
          <span>
            <PersonName person={item.from} viewer={viewer} locale={locale} /> {ui.askedFor} {target}{" "}
            {w.askedText(item.asked_at, data.timezone, data.day)}
          </span>
        </>
      );
    case "mention":
      return (
        <>
          <Avatar person={item.from} viewer={viewer} locale={locale} decorative />
          <span>
            <PersonName person={item.from} viewer={viewer} locale={locale} /> {ui.mentioned} {target}{" "}
            {w.askedText(item.mentioned_at, data.timezone, data.day)}
          </span>
          <span className="q">
            <RefText text={item.text} />
          </span>
        </>
      );
    case "stale":
      return (
        <>
          <span className="stale">{w.staleText(item.idle_business_days)}</span>
          {item.owner && item.owner.handle !== data.person.handle ? (
            <Owner person={item.owner} viewer={viewer} locale={locale} />
          ) : null}
        </>
      );
  }
}

function Owner({ person, viewer, locale }: { person: Person; viewer: string } & L) {
  return (
    <span>
      <span className="vh">{meWords(locale).ui.owner}</span>
      <Avatar person={person} viewer={viewer} locale={locale} />
    </span>
  );
}

// ---------------------------------------------------------------- open cards

/** The card's other owner and co-owners as avatars before the row's meta, when it is shared. */
function withShared(c: DayCard, meta: ReactNode, locale: Locale, viewer?: string): ReactNode {
  if (c.shared_with.length === 0) return meta;
  return (
    <>
      <span>
        <span className="vh">{meWords(locale).ui.with}</span>
        <AvatarStack people={c.shared_with} viewer={viewer} locale={locale} />
      </span>{" "}
      {meta}
    </>
  );
}

/** "→ O1": the objective an open card advances (the project is already the row's mark). */
const objectiveTag = (c: DayCard) => (c.objective ? `→ ${c.objective.slice(c.objective.lastIndexOf("-") + 1)}` : null);

function DoingRow({ c, now, locale }: { c: DayCard; now: Date } & L) {
  return (
    <OpenCardRow
      cardRef={c.ref}
      title={c.title}
      tag={objectiveTag(c)}
      mark={<ProjectMark project={c.project} named={locale} />}
      meta={withShared(
        c,
        c.stale && c.idle_business_days !== null ? (
          <span className="stale">{feedWords(locale).idleText(c.idle_business_days)}</span>
        ) : (
          relativeTime(c.latest_at, now, locale)
        ),
        locale,
      )}
      fact={
        c.done_when ? (
          <>
            {meWords(locale).ui.doneWhen}{" "}
            <span className="tx">
              <RefText text={c.done_when} />
            </span>
          </>
        ) : undefined
      }
    />
  );
}

function WaitingRow({ c, locale }: { c: DayCard } & L) {
  const w = feedWords(locale);
  const ui = meWords(locale).ui;
  const overdue = c.days_overdue !== null;
  return (
    <OpenCardRow
      cardRef={c.ref}
      title={c.title}
      tag={objectiveTag(c)}
      mark={<ProjectMark project={c.project} named={locale} />}
      meta={withShared(
        c,
        overdue ? (
          <span className="over">{w.overdueShort(c.days_overdue ?? 0)}</span>
        ) : c.recheck_on ? (
          ui.lookOn(w.dayMonth(c.recheck_on))
        ) : undefined,
        locale,
      )}
      fact={
        c.waiting_for ? (
          <>
            {ui.waits}{" "}
            <span className="tx">
              <RefText text={c.waiting_for} />
            </span>
            {overdue && c.recheck_on ? `, ${ui.lookOn(w.dayMonth(c.recheck_on))}` : null}
          </>
        ) : undefined
      }
    />
  );
}

function TodoRow({ c, data, now, locale }: { c: DayCard; data: PersonDayResponse; now: Date } & L) {
  const me = meWords(locale);
  const viewer = data.viewer.handle;
  let meta;
  if (c.requester) {
    const { day } = localParts(c.asked_at, data.timezone);
    meta = (
      <>
        <Avatar person={c.requester} viewer={viewer} locale={locale} /> {me.ui.asked}{" "}
        {me.askedDay(daysBetween(day, data.day), day)}
      </>
    );
  } else if (c.due_on) {
    meta = me.ui.due(feedWords(locale).dayMonth(c.due_on));
  } else {
    meta = relativeTime(c.asked_at, now, locale);
  }
  return (
    <OpenCardRow
      cardRef={c.ref}
      title={c.title}
      tag={objectiveTag(c)}
      mark={<ProjectMark project={c.project} named={locale} />}
      meta={withShared(c, meta, locale, viewer)}
    />
  );
}

// ---------------------------------------------------------------- side column

function Recorded({ data, locale }: { data: PersonDayResponse } & L) {
  const ui = meWords(locale).ui;
  const items = data.recorded_today;
  return (
    <section className="grp">
      <GroupHeader
        locale={locale}
        label={ui.recordedToday}
        count={items.length}
        end={data.is_viewer && items.length > 0 ? ui.toCheckout : undefined}
      />
      <div className="panel pad">
        {items.length === 0 ? (
          <p className="mut">{ui.nothingRecorded}</p>
        ) : (
          <ol className="log">
            {items.map((r) => (
              <RecordedRow key={r.event.id} r={r} data={data} locale={locale} />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function RecordedRow({ r, data, locale }: { r: RecordedEvent; data: PersonDayResponse } & L) {
  const w = feedWords(locale);
  const { what, pay } = meWords(locale).recordedLine(r.event, data.viewer.handle);
  const late = w.recordedLateText(r.event, data.timezone);
  return (
    <li>
      <time dateTime={r.event.at}>{w.eventTime(r.event, data.timezone, false)}</time>
      <ProjectMark project={r.project} named={locale} />
      <div>
        <Link href={`/c/${r.ref}`} title={r.title}>
          <b>{r.ref}</b>
        </Link>{" "}
        {what}
        {late ? <span className="mut"> · {late}</span> : null}
        {pay ? <div className="pay">{pay}</div> : null}
      </div>
    </li>
  );
}

function Following({
  items,
  viewer,
  timezone,
  now,
  locale,
}: {
  items: FollowedCard[];
  viewer: string;
  timezone: string;
  now: Date;
} & L) {
  if (items.length === 0) return null;
  const me = meWords(locale);
  return (
    <Group label={me.ui.following} count={items.length} locale={locale}>
      {items.map((f) => (
        <OpenCardRow
          key={f.ref}
          small
          cardRef={f.ref}
          title={f.title}
          mark={<StatusMark outcome={f.status} />}
          meta={f.owner ? <Avatar person={f.owner} viewer={viewer} locale={locale} /> : undefined}
          fact={
            f.latest_by_other ? (
              <>
                <PersonName person={f.latest_by_other.actor} viewer={viewer} locale={locale} />{" "}
                {me.followedVerb(f.latest_by_other, viewer)} {relativeTime(f.latest_by_other.at, now, locale)}
              </>
            ) : (
              me.ui.quietSince(feedWords(locale).shortDate(localParts(f.following_since, timezone).day))
            )
          }
        />
      ))}
    </Group>
  );
}
