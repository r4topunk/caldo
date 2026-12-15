import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { SayToAgent } from "@/components/ui-caldo";
import type { CardCitation, CardPageResponse, FeedCardEvent, LinkChip as LinkChipData } from "@/contracts";
import { describeLink } from "@/domain/link";
import { cn } from "@/lib/utils";
import { EventSentence } from "./card-row";
import { LinkChip } from "./link-chip";
import { Avatar, AvatarStack, PersonName, ProjectMark } from "./marks";
import { EventDetailText } from "./mention-text";
import { objectiveHref, RefText } from "./ref-text";
import { StatusChip, StatusMark } from "./status-mark";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { feedWords, localParts, safeUrl } from "./words";

const chipOf = (url: string | null, evidence: boolean): LinkChipData | null => {
  if (!url || !safeUrl(url)) return null;
  return { url: url.trim(), ...describeLink(url), evidence };
};

/** Chips that belong under one event in the timeline. */
function eventChips(e: FeedCardEvent): LinkChipData[] {
  if (e.kind === "update") return [chipOf(e.link, false)].filter((c): c is LinkChipData => !!c);
  if (e.kind === "done" || e.kind === "recorded_done") {
    return [chipOf(e.evidence, true)].filter((c): c is LinkChipData => !!c);
  }
  return [];
}


/**
 * /c/[ref] (app-v3.html "Card"): crumb to the project, title, phrases for the agent; then the
 * wait, "Pronto quando", evidence, definition, subtasks and every event newest first, with the
 * facts, followers and links beside them over 900px.
 */
export function CardPage({ data, locale }: { data: CardPageResponse; locale: Locale }) {
  const { card, project, timezone, today } = data;
  const w = feedWords(locale);
  const m = messages(locale).card;
  const viewer = data.viewer.handle;
  const people = new Map(
    [data.viewer, card.owner, ...card.co_owners, card.requester, ...data.followers, ...data.events.map((e) => e.actor)]
      .filter((p) => !!p)
      .map((p) => [p.handle.toLowerCase(), p]),
  );
  const personOf = (handle: string) => people.get(handle.toLowerCase()) ?? null;

  // The timeline does not repeat what the header shows as current: the open wait, "Pronto quando".
  const openWait = card.status === "waiting" ? data.events.find((e) => e.kind === "waiting") : undefined;
  const shown = (e: FeedCardEvent): FeedCardEvent =>
    e.kind === "started" && e.done_when && e.done_when === card.done_when ? { ...e, done_when: null } : e;

  const days: { day: string; events: FeedCardEvent[] }[] = [];
  for (const raw of data.events) {
    const e = shown(raw);
    const day = e.on; // the day it happened, not the day it was recorded
    const last = days[days.length - 1];
    if (last?.day === day) last.events.push(e);
    else days.push({ day, events: [e] });
  }

  const wait = card.status === "waiting" && card.recheck_on ? w.recheckRelative(card.recheck_on, today) : null;
  const evidence = card.status === "done" && (card.evidence || card.evidence_link);
  const open = card.status !== "done" && card.status !== "discarded";
  const due = card.due_on ? w.recheckRelative(card.due_on, today) : null;
  const doneCount = data.subtasks.filter((s) => s.done).length;

  return (
    <article className="cpg">
      <nav className="crumb" aria-label={messages(locale).common.breadcrumb}>
        <span className="proj-n">
          <ProjectMark project={project} />
          <span>{project.name}</span>
        </span>
        <span aria-hidden="true">/</span>
        <span className="ref">{card.ref}</span>
        <StatusChip outcome={card.outcome} locale={locale} />
      </nav>
      <h1 className="c-title">{card.title}</h1>
      <SayToAgent phrases={m.phrases(card.ref)} locale={locale} />

      <div className="cols">
        <div className="c-body">
          {wait && card.recheck_on ? (
            <dl className={cn("wait", wait.overdue && "over-box")}>
              <dt>{m.what}</dt>
              <dd>
                <RefText text={card.waiting_for ?? ""} />
              </dd>
              <dt>{m.lookOn}</dt>
              <dd>
                <span className="when">{w.shortDate(card.recheck_on)}</span>
                {wait.overdue ? (
                  <span className="over">{wait.text}</span>
                ) : (
                  <span className="rel">{wait.text}</span>
                )}
              </dd>
            </dl>
          ) : null}

          {card.done_when ? (
            <section className="blk" aria-labelledby="c-dw">
              <h2 id="c-dw">{m.doneWhen}</h2>
              <p className="done-when">
                <RefText text={card.done_when} />
              </p>
            </section>
          ) : null}

          {evidence ? (
            <section className="blk" aria-labelledby="c-ev">
              <h2 id="c-ev">{m.evidence}</h2>
              {card.evidence ? (
                <p className="done-when">
                  <RefText text={card.evidence} />
                </p>
              ) : null}
              {card.evidence_link ? (
                <div className="chips">
                  <LinkChip chip={card.evidence_link} locale={locale} />
                </div>
              ) : null}
            </section>
          ) : null}

          {card.definition ? (
            <section className="blk" aria-labelledby="c-def">
              <h2 id="c-def">{m.definition}</h2>
              <p className="c-def">
                <RefText text={card.definition} />
              </p>
            </section>
          ) : null}

          {data.subtasks.length > 0 ? (
            <section className="blk" aria-labelledby="c-sub">
              <h2 id="c-sub">
                {m.subtasks}{" "}
                <span>{m.nOfM(doneCount, data.subtasks.length)}</span>
              </h2>
              <ul className="sub-l">
                {data.subtasks.map((s) => (
                  <li key={s.id} className={cn(s.done && "dn")}>
                    <span className="box" aria-hidden="true">
                      {s.done ? <CheckIcon className="g" /> : null}
                    </span>
                    <span className="vh">{s.done ? m.subDone : m.subTodo}</span>
                    {s.title}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="blk" aria-labelledby="c-tl">
            <h2 id="c-tl">{m.records}</h2>
            <div className="panel pad">
              {days.map(({ day, events }) => {
                const h = w.cardDayHeading(day, today);
                return (
                  <Fragment key={day}>
                    <h3 className="day">
                      {h.label} <span>{h.date}</span>
                    </h3>
                    <ol className="log">
                      {events.map((e) => {
                        const detail = e === openWait ? null : w.eventDetail(e);
                        const chips = eventChips(e);
                        const late = w.recordedLateText(e, timezone);
                        return (
                          <li key={e.id}>
                            <time dateTime={e.at}>{w.eventTime(e, timezone, false)}</time>
                            <Avatar person={e.actor} viewer={viewer} locale={locale} decorative />
                            <div className="body">
                              <span>
                                <EventSentence event={e} viewer={viewer} locale={locale} personOf={personOf} />
                                {late ? <span className="mut"> · {late}</span> : null}
                              </span>
                              {detail ? (
                                <div className="pay">
                                  <EventDetailText kind={e.kind} text={detail} viewer={viewer} />
                                </div>
                              ) : null}
                              {chips.length ? (
                                <div className="chips">
                                  {chips.map((c) => (
                                    <LinkChip key={c.url} chip={c} locale={locale} />
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </Fragment>
                );
              })}
            </div>
          </section>
        </div>

        <aside aria-label={m.about}>
          <div className="panel pad">
            <dl className="kv">
              <dt>{m.owner}</dt>
              <dd>
                {card.owner ? (
                  <>
                    <Avatar person={card.owner} viewer={viewer} locale={locale} decorative />
                    <PersonName person={card.owner} viewer={viewer} locale={locale} />
                  </>
                ) : (
                  <span className="mut">{m.noOwner}</span>
                )}
              </dd>
              {card.co_owners.length > 0 ? (
                <>
                  <dt>{m.coOwners}</dt>
                  <dd>
                    {card.co_owners.map((p, i) => (
                      <span key={p.handle}>
                        {i > 0 ? " " : null}
                        <Avatar person={p} viewer={viewer} locale={locale} decorative />
                        <PersonName person={p} viewer={viewer} locale={locale} />
                      </span>
                    ))}
                  </dd>
                </>
              ) : null}
              <dt>{m.requestedBy}</dt>
              <dd>
                <Avatar person={card.requester} viewer={viewer} locale={locale} decorative />
                <PersonName person={card.requester} viewer={viewer} locale={locale} />
              </dd>
              <dt>{m.project}</dt>
              <dd>
                <ProjectMark project={project} />
                <span className="c-proj">{project.name}</span>
              </dd>
              {data.workstream ? (
                <>
                  <dt>{m.workstream}</dt>
                  <dd>
                    <span className="c-proj">{data.workstream.name}</span>
                  </dd>
                </>
              ) : null}
              {data.objective ? (
                <>
                  <dt>{m.objective}</dt>
                  <dd className="c-obj">
                    <Link href={objectiveHref(data.objective.ref)} className="card-ref">
                      {data.objective.ref}
                    </Link>
                    <span className="c-proj">{data.objective.title}</span>
                    <span className="mut">
                      {data.objective.status === "closed"
                        ? m.closedObjective
                        : m.until(w.shortDate(data.objective.period_end))}
                    </span>
                  </dd>
                </>
              ) : data.project_has_objectives ? (
                <>
                  <dt>{m.objective}</dt>
                  <dd className="c-obj">
                    <span className="mut">{m.noObjective}</span>
                    {open && data.project_has_active_objectives ? (
                      <SayToAgent phrases={[m.linkObjective(card.ref)]} locale={locale} />
                    ) : null}
                  </dd>
                </>
              ) : null}
              <dt>{m.due}</dt>
              <dd>
                {card.due_on && due ? (
                  <>
                    {w.shortDate(card.due_on)}
                    {open ? (
                      due.overdue ? (
                        <span className="over">{due.text}</span>
                      ) : (
                        <span className="mut">{due.text}</span>
                      )
                    ) : null}
                  </>
                ) : (
                  <span className="mut">{m.noDue}</span>
                )}
              </dd>
              {card.started_at ? (
                <>
                  <dt>{m.started}</dt>
                  <dd>{w.dayTime(card.started_at, timezone, today)}</dd>
                </>
              ) : null}
              <dt>{m.created}</dt>
              <dd>
                {w.shortDate(localParts(card.created_at, timezone).day)}
                <span className="mut">
                  {messages(locale).common.via} {card.created_via}
                </span>
              </dd>
              {data.followers.length > 0 ? (
                <>
                  <dt>{m.followers}</dt>
                  <dd>
                    <AvatarStack people={data.followers} viewer={viewer} locale={locale} />
                  </dd>
                </>
              ) : null}
            </dl>
          </div>
          {data.links.length > 0 ? (
            <section className="grp" aria-labelledby="c-links">
              <h2 className="grp-h" id="c-links">
                {m.links} <b>{data.links.length}</b>
              </h2>
              <div className="chips">
                {data.links.map((c) => (
                  <LinkChip key={c.url} chip={c} locale={locale} />
                ))}
              </div>
            </section>
          ) : null}
          <CitationList id="c-cites" title={m.cites} cards={data.citations.cites} />
          <CitationList id="c-cited-by" title={m.citedBy} cards={data.citations.cited_by} />
        </aside>
      </div>
    </article>
  );
}

/** Cards named by ref in text, one direction (what this card cites, or who cites it). */
function CitationList({ id, title, cards }: { id: string; title: string; cards: CardCitation[] }) {
  if (cards.length === 0) return null;
  return (
    <section className="grp" aria-labelledby={id}>
      <h2 className="grp-h" id={id}>
        {title} <b>{cards.length}</b>
      </h2>
      <ul className="cite-l">
        {cards.map((c) => (
          <li key={c.ref}>
            <StatusMark outcome={c.status} />
            <Link href={`/c/${c.ref}`} className="card-ref">
              {c.ref}
            </Link>
            <span className={cn("t", c.status === "discarded" && "x")}>{c.title}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Loading state of the card page: bars in the sizes of the crumb, title and phrases. */
export function CardPageSkeleton({ locale }: { locale: Locale }) {
  return (
    <div aria-busy="true">
      <p role="status" className="vh">
        {messages(locale).card.loading}
      </p>
      <div aria-hidden="true">
        <span className="sk" style={{ width: 180, height: 12, margin: "6px 0 18px" }} />
        <span className="sk" style={{ width: "60%", height: 22, margin: "6px 0" }} />
        <span className="sk" style={{ width: "45%", height: 30, marginTop: 16 }} />
        <span className="sk" style={{ width: 220, height: 12, marginTop: 28 }} />
      </div>
    </div>
  );
}
