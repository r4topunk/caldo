import Link from "next/link";
import type { PeopleResponse } from "@/contracts";
import { AgentBadge, Avatar, ProjectMark } from "@/components/feed/marks";
import { PageHead, TableShell } from "@/components/ui-caldo";
import type { Locale } from "@/i18n/locale";
import { meWords } from "./words";

/** Time (app-v3.html "Time", A8): work in progress per person. No done counts, no ranking. */
export function TeamTable({ data, locale }: { data: PeopleResponse; locale: Locale }) {
  const me = meWords(locale);
  const ui = me.ui;
  const viewer = data.viewer.handle;
  const columns = [
    { label: ui.teamPerson },
    { label: ui.teamDoing },
    { label: ui.teamWaiting, className: "hide-s" },
    { label: ui.teamProjects, className: "hide-s" },
  ];
  return (
    <>
      <PageHead title={ui.team} sub={ui.teamSub(me.peopleCount(data.people.length))} />
      <TableShell columns={columns} label={ui.teamTable}>
        {data.people.map((row) => (
          <tr key={row.person.handle}>
            <td className="nw">
              <Avatar person={row.person} viewer={viewer} locale={locale} decorative />{" "}
              <Link href={row.person.handle === viewer ? "/me" : `/u/${row.person.handle}`}>
                <b>{row.person.name}</b>
              </Link>
              <AgentBadge person={row.person} locale={locale} />
            </td>
            {row.doing.length === 0 ? (
              <td className="mut">{ui.nothingDoing}</td>
            ) : (
              <td>
                {row.doing.map((d, i) => (
                  <span key={d.ref}>
                    {i > 0 ? <br /> : null}
                    <Link href={`/c/${d.ref}`} className={i > 0 ? "mut" : undefined}>
                      {d.title}
                    </Link>
                  </span>
                ))}
              </td>
            )}
            <td className="hide-s mut num">{row.waiting_count}</td>
            <td className="hide-s nw">
              {row.projects.map((p, i) => (
                <span key={p.id}>
                  {i > 0 ? " " : null}
                  <ProjectMark project={p} named={locale} />
                </span>
              ))}
            </td>
          </tr>
        ))}
      </TableShell>
      <p className="note">{ui.teamNote}</p>
    </>
  );
}
