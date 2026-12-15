import type { ReactNode } from "react";
import type { Outcome } from "@/contracts";
import { StatusMark } from "@/components/feed/status-mark";
import { feedWords } from "@/components/feed/words";
import type { Locale } from "@/i18n/locale";

/** Group header (app-v3.html `.grp-h`): status mark, label (the status word by default), count, `end`. */
export function GroupHeader({
  status,
  label,
  count,
  end,
  locale,
}: {
  locale: Locale;
  status?: Outcome;
  label?: ReactNode;
  count?: number;
  end?: ReactNode;
}) {
  return (
    <h2 className="grp-h">
      {status ? <StatusMark outcome={status} /> : null}
      {label ?? (status ? feedWords(locale).outcome[status] : null)}
      {count !== undefined ? <b>{count}</b> : null}
      {end ? <span className="end">{end}</span> : null}
    </h2>
  );
}

/** A group of rows (`section.grp`): the header, then the rows in one `ul.panel`. Children are `<li>`s. */
export function Group({
  status,
  label,
  count,
  end,
  children,
  locale,
}: {
  locale: Locale;
  status?: Outcome;
  label?: ReactNode;
  count?: number;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grp">
      <GroupHeader status={status} label={label} count={count} end={end} locale={locale} />
      <ul className="panel">{children}</ul>
    </section>
  );
}
