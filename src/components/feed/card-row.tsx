import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import type { FeedCard, FeedCardEvent, Person } from "@/contracts";
import { cn } from "@/lib/utils";
import { LinkChip } from "./link-chip";
import { AvatarStack, Avatar, PersonName } from "./marks";
import { StatusMark } from "./status-mark";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { feedWords, type PhrasePart } from "./words";

/** A phrase with people in it: names bold, the viewer as "você". */
export function Phrase({ parts, viewer, locale }: { parts: PhrasePart[]; viewer: string; locale: Locale }) {
  return (
    <>
      {parts.map((p, i) =>
        typeof p === "string" ? (
          <Fragment key={i}>{p}</Fragment>
        ) : (
          <PersonName key={i} person={p.person} viewer={viewer} locale={locale} />
        ),
      )}
    </>
  );
}

/**
 * "<name> <phrase> via <client>": one event as a sentence. `via client` is bound to the phrase's
 * last word, so it never sits alone on a line and the client label never breaks at its hyphen.
 */
export function EventSentence({
  event,
  viewer,
  locale,
  personOf,
}: {
  event: FeedCardEvent;
  viewer: string;
  locale: Locale;
  personOf?: (handle: string) => Person | null;
}) {
  const parts = feedWords(locale).eventPhrase(event, personOf);
  const last = parts[parts.length - 1];
  let head: PhrasePart[] = parts.slice(0, -1);
  let tail: PhrasePart[] = [last];
  if (typeof last === "string") {
    const cut = last.lastIndexOf(" ");
    head = [...head, last.slice(0, cut + 1)];
    tail = [last.slice(cut + 1)];
  }
  return (
    <>
      <PersonName person={event.actor} viewer={viewer} locale={locale} />{" "}
      <Phrase parts={head} viewer={viewer} locale={locale} />
      <span className="whitespace-nowrap">
        <Phrase parts={tail} viewer={viewer} locale={locale} /> {messages(locale).common.via} {event.client}
      </span>
    </>
  );
}

/** One card that moved in the period (feed-v2.html `cardRow`). */
export function CardRow({
  card,
  viewer,
  timezone,
  week,
  locale,
}: {
  card: FeedCard;
  viewer: string;
  timezone: string;
  week: boolean;
  locale: Locale;
}) {
  const w = feedWords(locale);
  const m = messages(locale).feed;
  const fact = card.request ? null : w.factText(card);
  const bare = !fact && !card.request;
  const n = card.events.length;
  const word = w.outcome[card.outcome];
  const hasExtra = bare || card.links.length > 0 || n > 1;
  return (
    <li className="crow">
      <span className="mk">
        <StatusMark outcome={card.outcome} />
      </span>
      <div className="t">
        <Link href={`/c/${card.ref}`}>{card.title}</Link> <span className="ref">{card.ref}</span>
      </div>
      <div className="meta">
        <AvatarStack people={card.people} viewer={viewer} locale={locale} />
        <time dateTime={card.latest_at} title={`${messages(locale).common.via} ${card.latest_client}`}>
          {card.events[0] ? w.eventTime(card.events[0], timezone, week) : w.whenText(card.latest_at, timezone, week)}
        </time>
      </div>
      {card.request ? (
        <p className="fact">
          <span className="st s-request">{word}</span> {m.from}{" "}
          <PersonName person={card.request.from} viewer={viewer} locale={locale} /> {m.to}{" "}
          <PersonName person={card.request.to} viewer={viewer} locale={locale} />
        </p>
      ) : fact ? (
        <p className="fact">
          <span className={cn("st", `s-${card.outcome}`)}>{word}</span>{" "}
          <span className="tx">{fact}</span>
        </p>
      ) : null}
      {hasExtra ? (
        <div className="extra">
          {bare ? <span className={cn("st", `s-${card.outcome}`)}>{word}</span> : null}
          {card.links.map((l) => (
            <LinkChip key={l.url} chip={l} locale={locale} />
          ))}
          {n > 1 ? (
            <details className="log-d">
              <summary className="more">
                <ChevronDownIcon className="ic" aria-hidden="true" />
                <span>
                  <span className="vh">{m.seeThe}</span>
                  {m.records(n)}
                </span>
              </summary>
              <ol className={cn("log", week && "wk")}>
                {card.events.map((e) => {
                  const late = w.recordedLateText(e, timezone);
                  return (
                    <li key={e.id}>
                      <time dateTime={e.at}>{w.eventTime(e, timezone, week)}</time>
                      <Avatar person={e.actor} viewer={viewer} locale={locale} decorative />
                      <span>
                        <EventSentence event={e} viewer={viewer} locale={locale} />
                        {late ? <span className="mut"> · {late}</span> : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </details>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
