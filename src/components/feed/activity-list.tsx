"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityEvent, ActivityResponse } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { ActivityDays } from "./activity-row";
import { type ActivityState, activityApiUrl } from "./activity-url";

/** How far below the viewport the next page starts loading. */
const PRELOAD_MARGIN = "800px 0px";

/**
 * The timeline with infinite scroll: the server renders the first page; when the end of the list
 * nears the viewport, the next page of the same filters comes from `GET /api/v1/feed/activity`
 * (the session cookie authenticates). Every page joins one event list rendered by one
 * `ActivityDays`, so a day or a moment cut by a page boundary is grouped again as a whole
 * (one heading, one summary, one row per moment). Remount it when the filters change (`key`).
 * The button stays as the fallback (no IntersectionObserver, an error to retry).
 */
export function ActivityList({
  events: initialEvents,
  cursor: initialCursor,
  state,
  viewer,
  timezone,
  today,
  seenAt,
  locale,
}: {
  locale: Locale;
  events: ActivityEvent[];
  cursor: string | null;
  state: ActivityState;
  viewer: string;
  timezone: string;
  today: string;
  seenAt?: string | null;
}) {
  const [events, setEvents] = useState(initialEvents);
  const [cursor, setCursor] = useState(initialCursor);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const loading = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!cursor || loading.current) return;
    loading.current = true;
    setStatus("loading");
    try {
      const res = await fetch(activityApiUrl(state, cursor), { credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      const page = (await res.json()) as ActivityResponse;
      setEvents((prev) => {
        const ids = new Set(prev.map((e) => e.id));
        return [...prev, ...page.events.filter((e) => !ids.has(e.id))];
      });
      setCursor(page.next_cursor);
      setStatus("idle");
    } catch {
      setStatus("error");
    } finally {
      loading.current = false;
    }
  }, [cursor, state]);

  // Load when the sentinel nears the viewport; stop after an error until the person retries.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor || status === "error" || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void load();
    }, { rootMargin: PRELOAD_MARGIN });
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, status, load]);

  return (
    <>
      <ActivityDays
        events={events}
        viewer={viewer}
        timezone={timezone}
        today={today}
        seenAt={seenAt}
        state={state}
        locale={locale}
      />
      {cursor ? (
        <div className="evmore" ref={sentinel}>
          <button type="button" className="btn sec" onClick={load} disabled={status === "loading"} aria-busy={status === "loading"}>
            {status === "loading" ? messages(locale).common.loading : messages(locale).feed.loadMore}
          </button>
          {status === "error" ? (
            <span role="alert" className="mut">
              {messages(locale).feed.loadFailed}
            </span>
          ) : null}
        </div>
      ) : events.length > initialEvents.length ? (
        <p className="evend mut">{messages(locale).feed.end}</p>
      ) : null}
    </>
  );
}
