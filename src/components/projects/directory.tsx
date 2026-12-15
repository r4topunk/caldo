import Link from "next/link";
import { joinProjectAction, leaveProjectAction } from "@/app/(app)/projects/actions";
import type { DirectoryProject, ListProjectsOutput } from "@/contracts";
import { ProjectMark } from "@/components/feed/marks";
import { GroupHeader, PageHead, TableShell } from "@/components/ui-caldo";
import { MembershipButton } from "./membership-button";
import type { Locale } from "@/i18n/locale";
import { projectsWords } from "./words";

type Words = ReturnType<typeof projectsWords>;

function Row({ p, w }: { p: DirectoryProject; w: Words }) {
  const member = p.role !== null;
  return (
    <tr>
      <td className="nw">
        <ProjectMark project={p} />{" "}
        {member ? (
          <Link href={`/p/${p.slug}`}>
            <b>{p.name}</b>
          </Link>
        ) : (
          <b>{p.name}</b>
        )}{" "}
        {p.role ? <span className="role">{w.role[p.role]}</span> : null}
        {p.private ? (
          <>
            {" "}
            <span className="role">{w.private}</span>
          </>
        ) : null}
      </td>
      <td className="num hide-s mut">{w.people(p.member_count)}</td>
      <td className="num hide-s mut">{w.open(p.open_count)}</td>
      <td className="nw">
        {member ? (
          <form action={leaveProjectAction}>
            <input type="hidden" name="project" value={p.slug} />
            <MembershipButton
              className="btn sec"
              pending={w.leaving}
              confirm={p.private ? w.leavePrivateConfirm(p.name) : w.leaveConfirm(p.name)}
            >
              {w.leave}
            </MembershipButton>
          </form>
        ) : p.can_join ? (
          <form action={joinProjectAction}>
            <input type="hidden" name="project" value={p.slug} />
            <MembershipButton className="btn" pending={w.joining}>
              {w.join}
            </MembershipButton>
          </form>
        ) : null}
      </td>
    </tr>
  );
}

/** Projetos: the viewer's projects, then the open ones they can join. Private ones show only to members. */
export function ProjectDirectory({ data, locale }: { data: ListProjectsOutput; locale: Locale }) {
  const w = projectsWords(locale);
  const columns = [
    { label: w.colProject },
    { label: w.colPeople, className: "num hide-s" },
    { label: w.colOpen, className: "num hide-s" },
    { label: <span className="vh">{w.colAction}</span>, className: "nw" },
  ];
  const mine = data.projects.filter((p) => p.role !== null);
  const others = data.projects.filter((p) => p.role === null);
  return (
    <>
      <PageHead title={w.title} sub={w.sub} />
      <section className="grp">
        <GroupHeader label={w.mine} count={mine.length} locale={locale} />
        {mine.length === 0 ? (
          <p className="note">{w.noneMine}</p>
        ) : (
          <TableShell columns={columns} label={w.mine}>
            {mine.map((p) => (
              <Row key={p.id} p={p} w={w} />
            ))}
          </TableShell>
        )}
      </section>
      <section className="grp">
        <GroupHeader label={w.others} count={others.length} locale={locale} />
        {others.length === 0 ? (
          <p className="note">{w.noneOthers}</p>
        ) : (
          <TableShell columns={columns} label={w.others}>
            {others.map((p) => (
              <Row key={p.id} p={p} w={w} />
            ))}
          </TableShell>
        )}
      </section>
      <p className="note">{w.note}</p>
    </>
  );
}
