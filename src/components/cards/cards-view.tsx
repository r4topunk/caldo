import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { CardQueryResponse, CardQueryRow } from "@/contracts";
import { relativeTime } from "@/components/feed/format";
import { Avatar, ProjectMark, personLabel } from "@/components/feed/marks";
import { StatusChip } from "@/components/feed/status-mark";
import { feedWords } from "@/components/feed/words";
import { PageHead, TableShell } from "@/components/ui-caldo";
import type { Locale } from "@/i18n/locale";
import { type CardsState, cardsUrl, isFiltered } from "./cards-url";
import { CopyQueryLink } from "./copy-link";
import { CardsFilterForm } from "./filter-form";
import { cardsWords, countText } from "./words";

/** /cards (app-v3.html "Cards"): one URL state, server-rendered. */
export function CardsView({ data, state, locale }: { data: CardQueryResponse; state: CardsState; locale: Locale }) {
  const w = cardsWords(locale);
  const ui = w.ui;
  const columns = [
    { label: ui.card },
    { label: ui.project, className: "hide-s" },
    { label: ui.owner },
    { label: ui.status },
    { label: ui.lastRecord, className: "nw" },
    { label: ui.due, className: "hide-s" },
  ];
  const filtered = isFiltered(state);
  const href = cardsUrl(state);
  return (
    <>
      <PageHead
        title={ui.title}
        sub={countText(w, data.total, data.scope_total, state.status, filtered)}
        end={<CopyQueryLink href={href} locale={locale} />}
      />
      <CardsFilterForm
        key={href}
        state={state}
        projects={data.filters.projects}
        workstreams={data.filters.workstreams}
        people={data.filters.people}
        viewer={data.viewer.handle}
        locale={locale}
      />
      {data.cards.length === 0 ? (
        <div className="empty">
          {filtered ? ui.noneFiltered : ui.none}
          {filtered || state.status !== "open" ? (
            <>
              <br />
              <Link className="act" href="/cards">
                {ui.clearFilters}
              </Link>
            </>
          ) : null}
        </div>
      ) : (
        <TableShell columns={columns} label={ui.title}>
          {data.cards.map((c) => (
            <Row key={c.ref} row={c} data={data} locale={locale} />
          ))}
        </TableShell>
      )}
      <Pager data={data} state={state} locale={locale} />
      <p className="note">{ui.note}</p>
    </>
  );
}

function Row({ row, data, locale }: { row: CardQueryRow; data: CardQueryResponse; locale: Locale }) {
  const w = feedWords(locale);
  const ui = cardsWords(locale).ui;
  const viewer = data.viewer.handle;
  const open = row.status !== "done" && row.status !== "discarded";
  return (
    <tr>
      <td className="t">
        <Link href={`/c/${row.ref}`}>{row.title}</Link> <span className="ref">{row.ref}</span>
        {row.workstream ? (
          <>
            {" "}
            <span className="role">{row.workstream.name}</span>
          </>
        ) : null}
      </td>
      <td className="hide-s nw">
        <ProjectMark project={row.project} /> {row.project.name}
      </td>
      <td className="nw">
        {row.owner ? (
          <>
            <Avatar person={row.owner} viewer={viewer} locale={locale} />{" "}
            <span className="hide-s" aria-hidden="true">
              {row.owner.handle === viewer ? ui.you : personLabel(row.owner, locale)}
            </span>
          </>
        ) : (
          <span className="mut">{ui.noOwner}</span>
        )}
      </td>
      <td>
        <StatusChip outcome={row.status} locale={locale} />
      </td>
      <td className="nw num">
        {row.stale_days !== null ? (
          <span className="stale">{w.staleText(row.stale_days)}</span>
        ) : row.overdue_days !== null ? (
          <span className="over">{w.overdueText(row.overdue_days)}</span>
        ) : (
          <span className="mut">{relativeTime(row.last_event_at, new Date(data.as_of), locale)}</span>
        )}
      </td>
      <td className="hide-s nw">
        {row.due_on ? (
          <span className={open && row.due_on < data.today ? "stale" : "mut"}>{w.dayMonth(row.due_on)}</span>
        ) : null}
      </td>
    </tr>
  );
}

function Pager({ data, state, locale }: { data: CardQueryResponse; state: CardsState; locale: Locale }) {
  if (data.pages <= 1) return null;
  const ui = cardsWords(locale).ui;
  const prev = data.page > 1 ? cardsUrl({ ...state, page: data.page - 1 }) : null;
  const next = data.page < data.pages ? cardsUrl({ ...state, page: data.page + 1 }) : null;
  return (
    <nav className="pager" aria-label={ui.pages}>
      {prev ? (
        <Link className="fb" href={prev} rel="prev">
          <ChevronLeftIcon className="g" aria-hidden="true" />
          {ui.previous}
        </Link>
      ) : (
        <span className="fb" aria-disabled="true">
          <ChevronLeftIcon className="g" aria-hidden="true" />
          {ui.previous}
        </span>
      )}
      <span className="num">{ui.page(data.page, data.pages)}</span>
      {next ? (
        <Link className="fb" href={next} rel="next">
          {ui.next}
          <ChevronRightIcon className="g" aria-hidden="true" />
        </Link>
      ) : (
        <span className="fb" aria-disabled="true">
          {ui.next}
          <ChevronRightIcon className="g" aria-hidden="true" />
        </span>
      )}
    </nav>
  );
}

/** Loading state: the title is real, the table is bars. */
export function CardsSkeleton({ locale }: { locale: Locale }) {
  const ui = cardsWords(locale).ui;
  return (
    <div aria-busy="true">
      <p role="status" className="vh">
        {ui.loading}
      </p>
      <PageHead title={ui.title} />
      <div className="panel tbl-p" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="pad">
            <span className="sk" style={{ width: `${70 - i * 6}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}
