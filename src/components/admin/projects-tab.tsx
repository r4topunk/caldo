import Link from "next/link";
import {
  createProjectAction,
  createWorkstreamAction,
  removeProjectMemberAction,
  renameWorkstreamAction,
  setArchivedAction,
  setPrivateAction,
  setProjectMemberAction,
  setWorkstreamArchivedAction,
  updateProjectAction,
} from "@/app/(app)/admin/actions";
import type { AdminProject, AdminWorkstream, ProjectMembersOutput } from "@/contracts";
import { AgentBadge, Avatar, AvatarStack, ProjectMark } from "@/components/feed/marks";
import { TableShell } from "@/components/ui-caldo";
import type { Locale } from "@/i18n/locale";
import { ActionForm, AutoSelect, Select, SubmitButton } from "./forms";
import { adminWords } from "./words";

type L = { locale: Locale };

/**
 * Projetos tab (app-v3.html admin "prj" pane): the project table and, on the right, the people of
 * the project named by `?project=` and its workstreams ("frentes"). Org admins also create, rename,
 * set the icon and archive projects.
 */
export function ProjectsTab({
  projects,
  selected,
  members,
  workstreams,
  canManageOrg,
  viewer,
  locale,
}: {
  projects: AdminProject[];
  selected: AdminProject | null;
  members: ProjectMembersOutput | null;
  workstreams: AdminWorkstream[];
  canManageOrg: boolean;
  viewer: string;
} & L) {
  const ui = adminWords(locale).ui;
  return (
    <>
      {canManageOrg ? (
        <ActionForm action={createProjectAction} className="filt">
          <label className="inp sm">
            <span className="sr-only">{ui.projectName}</span>
            <input name="name" placeholder={ui.projectName} autoComplete="off" required maxLength={64} />
          </label>
          <label className="inp adm-slug">
            <span className="sr-only">{ui.slugLabel}</span>
            <input
              name="slug"
              placeholder="SLUG"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={20}
              pattern="[A-Za-z][A-Za-z0-9]{1,19}"
              title={ui.slugTitle}
            />
          </label>
          <SubmitButton pending={ui.creating}>{ui.createProject}</SubmitButton>
        </ActionForm>
      ) : null}

      <div className="cols adm-cols">
        <TableShell
          label={ui.projects}
          columns={[
            { label: ui.project },
            { label: ui.lead },
            { label: ui.people, className: "num" },
            { label: ui.open, className: "num hide-s" },
          ]}
        >
          {projects.map((p) => (
            <tr key={p.id} className={p.id === selected?.id ? "on" : undefined}>
              <td className="nw">
                <ProjectMark project={p} />{" "}
                <Link
                  href={`/admin?tab=projects&project=${encodeURIComponent(p.slug)}`}
                  scroll={false}
                  aria-current={p.id === selected?.id ? "true" : undefined}
                >
                  <b>{p.name}</b>
                </Link>{" "}
                <span className="ref hide-s">{p.slug.toUpperCase()}</span>
                {p.archived ? (
                  <>
                    {" "}
                    <span className="role">{ui.archived}</span>
                  </>
                ) : null}
                {p.private ? (
                  <>
                    {" "}
                    <span className="role">{ui.private}</span>
                  </>
                ) : null}
              </td>
              <td>
                {p.leads.length === 0 ? (
                  <span className="stale">{ui.noLead}</span>
                ) : p.leads.length === 1 ? (
                  <Avatar person={p.leads[0]} viewer={viewer} locale={locale} />
                ) : (
                  <AvatarStack people={p.leads} viewer={viewer} locale={locale} />
                )}
              </td>
              <td className="num mut">{p.member_count}</td>
              <td className="num mut hide-s">{p.open_count}</td>
            </tr>
          ))}
        </TableShell>

        {selected && members ? (
          <ProjectPeople
            project={selected}
            members={members}
            workstreams={workstreams}
            canManageOrg={canManageOrg}
            viewer={viewer}
            locale={locale}
          />
        ) : (
          <aside>
            <p className="note">{ui.noProjectsYet}</p>
          </aside>
        )}
      </div>
    </>
  );
}

function ProjectPeople({
  project,
  members,
  workstreams,
  canManageOrg,
  viewer,
  locale,
}: {
  project: AdminProject;
  members: ProjectMembersOutput;
  workstreams: AdminWorkstream[];
  canManageOrg: boolean;
  viewer: string;
} & L) {
  const w = adminWords(locale);
  const ui = w.ui;
  return (
    <aside aria-label={ui.peopleOf(project.name)}>
      <div className="grp-h">
        <ProjectMark project={project} />
        {project.name} <b>{ui.peopleWord}</b>
      </div>
      <div className="panel">
        {members.members.length === 0 ? <div className="conn mut">{ui.nobody}</div> : null}
        {members.members.map((m) => (
          <div className="conn" key={m.person.handle}>
            <Avatar person={m.person} viewer={viewer} locale={locale} decorative />
            <span>
              {m.person.name}
              <AgentBadge person={m.person} locale={locale} />
            </span>
            <div className="end">
              <ActionForm action={setProjectMemberAction}>
                <input type="hidden" name="slug" value={project.slug} />
                <input type="hidden" name="handle" value={m.person.handle} />
                <AutoSelect
                  name="role"
                  label={ui.roleIn(m.person.name, project.name)}
                  defaultValue={m.role}
                  options={w.roleOptions}
                />
              </ActionForm>
              <ActionForm action={removeProjectMemberAction} confirm={ui.takeOutConfirm(m.person.name, project.name)}>
                <input type="hidden" name="slug" value={project.slug} />
                <input type="hidden" name="handle" value={m.person.handle} />
                <SubmitButton className="adm-x" aria-label={ui.takeOutLabel(m.person.name)}>
                  {ui.takeOut}
                </SubmitButton>
              </ActionForm>
            </div>
          </div>
        ))}
        {members.candidates.length > 0 ? (
          <ActionForm action={setProjectMemberAction} className="conn">
            <input type="hidden" name="slug" value={project.slug} />
            <Select
              name="handle"
              label={ui.personToAdd}
              options={members.candidates.map((c) => ({ value: c.handle, label: c.name }))}
            />
            <div className="end">
              <Select name="role" label={ui.role} defaultValue="member" options={w.roleOptions} />
              <SubmitButton className="btn sec" pending={ui.adding}>
                {ui.add}
              </SubmitButton>
            </div>
          </ActionForm>
        ) : null}
      </div>

      <p className="note">{ui.projectNote}</p>

      <ProjectWorkstreams project={project} workstreams={workstreams} locale={locale} />

      {canManageOrg ? <ProjectSettings project={project} locale={locale} /> : null}
    </aside>
  );
}

/** Workstreams ("frentes") of the project: rename, archive, add. Leads and org admins. */
function ProjectWorkstreams({
  project,
  workstreams,
  locale,
}: { project: AdminProject; workstreams: AdminWorkstream[] } & L) {
  const ui = adminWords(locale).ui;
  return (
    <>
      <div className="grp-h adm-ws-h">
        <ProjectMark project={project} />
        {project.name} <b>{ui.workstreamsWord}</b>
      </div>
      <div className="panel">
        {workstreams.length === 0 ? <div className="conn mut">{ui.noWorkstreams}</div> : null}
        {workstreams.map((w) => (
          <div className="conn" key={w.slug}>
            <ActionForm action={renameWorkstreamAction} className="adm-ws-name">
              <input type="hidden" name="slug" value={project.slug} />
              <input type="hidden" name="workstream" value={w.slug} />
              <span className="inp sm">
                <input
                  name="name"
                  defaultValue={w.name}
                  aria-label={ui.workstreamName(w.name)}
                  required
                  maxLength={40}
                  autoComplete="off"
                />
              </span>
            </ActionForm>
            <div className="end">
              {w.archived ? (
                <span className="role">{ui.archivedWorkstream}</span>
              ) : (
                <span className="mut">{ui.openCount(w.open_count)}</span>
              )}
              <ActionForm
                action={setWorkstreamArchivedAction}
                confirm={w.archived ? undefined : ui.archiveWorkstreamConfirm(w.name)}
              >
                <input type="hidden" name="slug" value={project.slug} />
                <input type="hidden" name="workstream" value={w.slug} />
                <input type="hidden" name="archived" value={w.archived ? "false" : "true"} />
                <SubmitButton className="adm-x">{w.archived ? ui.reactivate : ui.archive}</SubmitButton>
              </ActionForm>
            </div>
          </div>
        ))}
        <ActionForm action={createWorkstreamAction} className="conn">
          <input type="hidden" name="slug" value={project.slug} />
          <span className="inp sm">
            <input
              name="name"
              placeholder={ui.newWorkstream}
              aria-label={ui.newWorkstreamLabel}
              required
              maxLength={40}
              autoComplete="off"
            />
          </span>
          <div className="end">
            <SubmitButton className="btn sec" pending={ui.creating}>
              {ui.createWorkstream}
            </SubmitButton>
          </div>
        </ActionForm>
      </div>
      <p className="note">{ui.workstreamNote}</p>
    </>
  );
}

function ProjectSettings({ project, locale }: { project: AdminProject } & L) {
  const ui = adminWords(locale).ui;
  return (
    <div className="panel pad adm-set">
      <ActionForm action={updateProjectAction}>
        <input type="hidden" name="slug" value={project.slug} />
        <dl className="kv">
          <dt>
            <label htmlFor="adm-p-name">{ui.name}</label>
          </dt>
          <dd>
            <span className="inp">
              <input id="adm-p-name" name="name" defaultValue={project.name} required maxLength={64} />
            </span>
          </dd>
          <dt>
            <label htmlFor="adm-p-slug">{ui.slug}</label>
          </dt>
          <dd>
            {project.has_cards ? (
              <span className="ref" title={ui.slugLocked}>
                {project.slug.toUpperCase()}
              </span>
            ) : (
              <span className="inp">
                <input
                  id="adm-p-slug"
                  name="new_slug"
                  defaultValue={project.slug.toUpperCase()}
                  maxLength={20}
                  pattern="[A-Za-z][A-Za-z0-9]{1,19}"
                  spellCheck={false}
                />
              </span>
            )}
          </dd>
          <dt>
            <label htmlFor="adm-p-icon">{ui.icon}</label>
          </dt>
          <dd>
            <span className="inp">
              <input
                id="adm-p-icon"
                name="icon_url"
                type="url"
                defaultValue={project.icon_url ?? ""}
                placeholder="https://…"
              />
            </span>
          </dd>
        </dl>
        <div className="adm-acts">
          <SubmitButton className="btn sec" pending={ui.saving}>
            {ui.saveProject}
          </SubmitButton>
        </div>
      </ActionForm>
      <ActionForm
        action={setArchivedAction}
        className="adm-acts"
        confirm={project.archived ? undefined : ui.archiveProjectConfirm(project.name)}
      >
        <input type="hidden" name="slug" value={project.slug} />
        <input type="hidden" name="archived" value={project.archived ? "false" : "true"} />
        <SubmitButton className="adm-x">{project.archived ? ui.unarchive : ui.archiveProject}</SubmitButton>
      </ActionForm>
      <ActionForm
        action={setPrivateAction}
        className="adm-acts"
        confirm={project.private ? ui.makeOpenConfirm(project.name) : ui.makePrivateConfirm(project.name)}
      >
        <input type="hidden" name="slug" value={project.slug} />
        <input type="hidden" name="private" value={project.private ? "false" : "true"} />
        <SubmitButton className="adm-x">{project.private ? ui.makeOpen : ui.makePrivate}</SubmitButton>
      </ActionForm>
    </div>
  );
}
