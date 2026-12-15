import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { OrgTab } from "@/components/admin/org-tab";
import { type AgentTokensPanel, PeopleTab } from "@/components/admin/people-tab";
import { ProjectsTab } from "@/components/admin/projects-tab";
import { adminWords } from "@/components/admin/words";
import { AdminFallback } from "@/components/fallbacks";
import { PageHead, pickTab, Tabs, type Tab } from "@/components/ui-caldo";
import { isCaldoError } from "@/domain/errors";
import {
  getOrgSettings,
  getProjectMembers,
  listAdminProjects,
  listAgentTokens,
  listPeople,
  listWorkstreams,
} from "@/services/admin";
import { getLocale } from "@/i18n/server";
import { pageTitle } from "@/i18n/messages";
import { getViewer } from "@/services/viewer";
import "./admin.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "admin") };
}

type Query = Record<string, string | string[] | undefined>;

/**
 * /admin (A6, A7): the one screen where the web UI writes. Org admins get Pessoas, Projetos and
 * Organização; a project lead gets only Projetos, limited to the projects they lead; anyone else
 * gets the not-found page. Tab, selected project and the agent whose tokens are open live in the URL
 * (?tab=, ?project=, ?agent=).
 */
export default function AdminPage({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <Suspense fallback={<AdminFallback />}>
      <AdminContent searchParams={searchParams} />
    </Suspense>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function AdminContent({ searchParams }: { searchParams: Promise<Query> }) {
  const { ctx } = await requireUser();
  const locale = await getLocale();
  const ui = adminWords(locale).ui;
  const query = await searchParams;
  const list = await listAdminProjects(ctx).catch((e: unknown) => {
    if (isCaldoError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const admin = list.can_manage_org;
  const viewer = await getViewer(ctx);
  const people = admin ? (await listPeople(ctx)).people : [];

  const tabs: Tab[] = admin
    ? [
        { key: "people", label: ui.people, count: people.length },
        { key: "projects", label: ui.projects, count: list.projects.length },
        { key: "org", label: ui.org },
      ]
    : [{ key: "projects", label: ui.projects, count: list.projects.length }];
  const tab = pickTab(query.tab, tabs.map((t) => t.key));

  let body;
  if (tab === "people") {
    const wantedAgent = first(query.agent)?.toLowerCase();
    const agent = people.find((p) => p.person.is_agent && p.person.handle.toLowerCase() === wantedAgent);
    const agentTokens: AgentTokensPanel | null = agent
      ? { person: agent.person, tokens: (await listAgentTokens(ctx, { handle: agent.person.handle })).tokens }
      : null;
    body = (
      <PeopleTab
        people={people}
        projects={list.projects}
        agentTokens={agentTokens}
        viewer={viewer.person.handle}
        locale={locale}
      />
    );
  } else if (tab === "org") {
    body = <OrgTab org={await getOrgSettings(ctx)} locale={locale} />;
  } else {
    const wanted = first(query.project)?.toLowerCase();
    const selected = list.projects.find((p) => p.slug.toLowerCase() === wanted) ?? list.projects[0] ?? null;
    const members = selected ? await getProjectMembers(ctx, { slug: selected.slug }) : null;
    const workstreams = selected ? (await listWorkstreams(ctx, { slug: selected.slug })).workstreams : [];
    body = (
      <ProjectsTab
        projects={list.projects}
        selected={selected}
        members={members}
        workstreams={workstreams}
        canManageOrg={admin}
        viewer={viewer.person.handle}
        locale={locale}
      />
    );
  }

  return (
    <>
      <PageHead title={ui.title} sub={viewer.organization.name} />
      {/* The first tab drops ?tab=; for a lead the only tab is Projetos. */}
      <Tabs label={ui.sections} tabs={tabs} current={tab} pathname="/admin" query={query} />
      {body}
    </>
  );
}
