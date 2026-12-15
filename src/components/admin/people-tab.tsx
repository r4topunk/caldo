import Link from "next/link";
import {
  addPersonAction,
  createAgentAction,
  createAgentTokenAction,
  removePersonAction,
  revokeAgentTokenAction,
  setOrgRoleAction,
} from "@/app/(app)/admin/actions";
import type { AdminPerson, AdminProject, TokenOutput } from "@/contracts";
import { TokenList } from "@/components/agents/lists";
import { AgentBadge, Avatar, ProjectMark } from "@/components/feed/marks";
import { clientName } from "@/components/shell/client-name";
import { CreateTokenForm } from "@/components/tokens/create-token-form";
import { GroupHeader, TableShell } from "@/components/ui-caldo";
import type { Locale } from "@/i18n/locale";
import { ActionForm, AutoSelect, ProjectPicker, Select, SubmitButton } from "./forms";
import { adminWords } from "./words";

/** The agent member whose tokens are open (`?agent=`), with its tokens. */
export type AgentTokensPanel = { person: AdminPerson["person"]; tokens: TokenOutput[] };

/**
 * Pessoas tab (app-v3.html admin "mem" pane): add by GitHub handle, create an agent member, org role,
 * projects, agent state; an agent's tokens open below the table (`?agent=handle`).
 */
export function PeopleTab({
  people,
  projects,
  agentTokens,
  viewer,
  locale,
}: {
  people: AdminPerson[];
  projects: AdminProject[];
  agentTokens: AgentTokensPanel | null;
  viewer: string;
  locale: Locale;
}) {
  const w = adminWords(locale);
  const ui = w.ui;
  const open = projects.filter((p) => !p.archived);
  return (
    <>
      <ActionForm action={addPersonAction} className="filt">
        <label className="inp sm">
          <span className="sr-only">{ui.githubUser}</span>
          <input name="handle" placeholder={ui.githubPlaceholder} autoComplete="off" spellCheck={false} required />
        </label>
        <ProjectPicker projects={open.map((p) => ({ slug: p.slug, name: p.name }))} locale={locale} />
        <SubmitButton pending={ui.adding}>{ui.addPerson}</SubmitButton>
      </ActionForm>

      <ActionForm action={createAgentAction} className="filt">
        <label className="inp sm">
          <span className="sr-only">{ui.agentHandle}</span>
          <input name="handle" placeholder={ui.agentHandlePlaceholder} autoComplete="off" spellCheck={false} required />
        </label>
        <label className="inp sm">
          <span className="sr-only">{ui.agentName}</span>
          <input name="display_name" placeholder={ui.agentNamePlaceholder} autoComplete="off" maxLength={64} required />
        </label>
        <label className="inp sm">
          <span className="sr-only">{ui.agentAvatar}</span>
          <input name="avatar_url" type="url" placeholder={ui.agentAvatarPlaceholder} autoComplete="off" />
        </label>
        <Select name="role" label={ui.agentRole} defaultValue="member" options={w.orgRoleOptions} />
        <ProjectPicker projects={open.map((p) => ({ slug: p.slug, name: p.name }))} locale={locale} />
        <SubmitButton pending={ui.adding}>{ui.addAgent}</SubmitButton>
      </ActionForm>

      <TableShell
        label={ui.orgPeople}
        columns={[
          { label: ui.person },
          { label: ui.role },
          { label: ui.projects, className: "hide-s" },
          { label: ui.agent },
          { label: <span className="sr-only">{ui.remove}</span> },
        ]}
      >
        {people.map((p) => (
          <tr key={p.person.handle}>
            <td className="nw">
              <Avatar person={p.person} viewer={viewer} locale={locale} decorative /> <b>{p.person.name}</b>
              <AgentBadge person={p.person} locale={locale} />{" "}
              <span className="mut hide-s">@{p.person.handle}</span>
            </td>
            <td>
              <ActionForm action={setOrgRoleAction}>
                <input type="hidden" name="handle" value={p.person.handle} />
                <AutoSelect
                  name="role"
                  label={ui.roleOf(p.person.name)}
                  defaultValue={p.role}
                  options={w.orgRoleOptions}
                />
              </ActionForm>
            </td>
            <td className="hide-s nw">
              {p.role === "admin" ? (
                <span className="mut">{ui.allProjects}</span>
              ) : p.projects.length === 0 ? (
                <span className="mut">{ui.noProjects}</span>
              ) : (
                p.projects.map(({ project, role }) => (
                  <span key={project.id} className="adm-prj">
                    <ProjectMark project={project} named={locale} />
                    {w.roleChip[role] ? <span className="role">{w.roleChip[role]}</span> : null}
                  </span>
                ))
              )}
            </td>
            <AgentCell person={p} locale={locale} />
            <td className="nw">
              <ActionForm
                action={removePersonAction}
                confirm={ui.removeConfirm(p.person.name)}
              >
                <input type="hidden" name="handle" value={p.person.handle} />
                <SubmitButton className="adm-x" aria-label={ui.removeLabel(p.person.name)}>
                  {ui.remove}
                </SubmitButton>
              </ActionForm>
            </td>
          </tr>
        ))}
      </TableShell>
      <p className="note">{ui.peopleNote}</p>
      <p className="note">{ui.agentNote}</p>

      {agentTokens ? <AgentTokens panel={agentTokens} locale={locale} /> : null}
    </>
  );
}

function AgentTokens({ panel, locale }: { panel: AgentTokensPanel; locale: Locale }) {
  const ui = adminWords(locale).ui;
  const handle = panel.person.handle;
  const active = panel.tokens.filter((t) => !t.revoked_at);
  return (
    <section className="grp" id="agent-tokens" aria-label={ui.agentTokensOf(panel.person.name)}>
      <GroupHeader
        label={ui.agentTokensOf(panel.person.name)}
        count={active.length}
        end={<Link href="/admin">{ui.close}</Link>}
        locale={locale}
      />
      {active.length === 0 ? <p className="note">{ui.agentTokensNone}</p> : null}
      <TokenList tokens={active} now={new Date()} action={revokeAgentTokenAction} hidden={{ handle }} locale={locale} />
      <div className="panel">
        <CreateTokenForm
          action={createAgentTokenAction}
          hidden={{ handle }}
          clientDefault={handle.toLowerCase()}
          locale={locale}
        />
      </div>
      <p className="note">{ui.agentTokensNote}</p>
    </section>
  );
}

function AgentCell({ person, locale }: { person: AdminPerson; locale: Locale }) {
  const ui = adminWords(locale).ui;
  const { agent } = person;
  // An agent member's tokens are managed here; a person manages their own in Agentes.
  const tokens = person.person.is_agent ? (
    <>
      {" · "}
      <Link
        href={`/admin?agent=${encodeURIComponent(person.person.handle)}#agent-tokens`}
        aria-label={ui.agentTokensLabel(person.person.name)}
      >
        {ui.agentTokens}
      </Link>
    </>
  ) : null;
  if (agent.state === "not_joined") return <td className="nw mut">{ui.notJoined}</td>;
  if (agent.state === "no_agent") {
    return (
      <td className="nw">
        <span className="stale">{ui.noAgent}</span>
        {tokens}
      </td>
    );
  }
  const name = (label: string | null) => clientName(label, locale);
  const names = agent.clients.length > 0 ? agent.clients.map(name).join(", ") : name(null);
  return (
    <td className="nw">
      <i className="dot" aria-hidden="true" />
      {names}
      {tokens}
    </td>
  );
}
