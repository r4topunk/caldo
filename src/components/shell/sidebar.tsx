import { ActivityIcon, FoldersIcon, HouseIcon, ListIcon, SearchIcon, SettingsIcon, ShieldIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { SidebarResponse } from "@/contracts";
import { Avatar, ProjectMark } from "@/components/feed/marks";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { clientName } from "./client-name";

/**
 * Which sidebar item a path belongs to: `me`, `feed`, `cards`, `team`, `projects`, `p:<slug>`, `agents`,
 * `settings`, `admin`.
 */
export function activeItem(path: string | null): string | null {
  if (!path) return null;
  const [, first, second] = path.toLowerCase().split("/");
  if (first === "me" || first === "feed" || first === "cards" || first === "admin" || first === "projects") return first;
  if (first === "team" || first === "u") return "team";
  if (first === "p" && second) return `p:${decodeURIComponent(second)}`;
  if (first === "settings" && !second) return "settings";
  if (first === "settings" || first === "connect") return "agents";
  return null;
}

function Item({
  href,
  label,
  current,
  icon,
  count,
  alert = false,
}: {
  href: string;
  label: string;
  current: boolean;
  icon: ReactNode;
  count?: number;
  alert?: boolean;
}) {
  const showCount = count !== undefined && (count > 0 || !alert);
  return (
    <Link
      href={href}
      className={cn("nv", alert && count ? "has-n" : null)}
      title={label}
      aria-current={current ? "page" : undefined}
    >
      {icon}
      <span>{label}</span>
      {showCount ? <b className={cn("n", alert && "al")}>{count}</b> : null}
    </Link>
  );
}

/**
 * App shell sidebar (app-v3.html, A1). Pure markup: `ActiveSidebar` passes the current path;
 * the Suspense fallback passes `data = null` (no counts, projects or viewer yet).
 * Collapses to an icon rail under 900px (caldo.css).
 */
export function Sidebar({
  data,
  path,
  locale,
}: {
  data: SidebarResponse | null;
  path: string | null;
  locale: Locale;
}) {
  const m = messages(locale).shell;
  const at = activeItem(path);
  const agent = data?.agent ?? null;
  const agentLabel = agent ? m.connected(clientName(agent.client_label, locale)) : m.connectAgent;
  return (
    <aside className="side" aria-label={m.nav} data-pending={data ? undefined : ""}>
      <Link href="/feed" className="brand" aria-label={`Caldo${data ? `, ${data.organization.name}` : ""}`}>
        caldo<i aria-hidden="true" />
        {data ? <span>{data.organization.name}</span> : null}
      </Link>
      <Link href="/cards" className="find" title={m.findCards}>
        <SearchIcon className="g" aria-hidden="true" />
        <span>{m.findCards}</span>
      </Link>
      <Item href="/feed" label={m.activity} current={at === "feed"} icon={<ActivityIcon className="g" aria-hidden="true" />} />
      <Item
        href="/me"
        label={m.myDay}
        current={at === "me"}
        icon={<HouseIcon className="g" aria-hidden="true" />}
        count={data?.attention_count}
        alert
      />
      <Item
        href="/cards"
        label={m.cards}
        current={at === "cards"}
        icon={<ListIcon className="g" aria-hidden="true" />}
        count={data?.open_count}
      />
      <Item href="/team" label={m.team} current={at === "team"} icon={<UsersIcon className="g" aria-hidden="true" />} />
      {data ? (
        <>
          <h3>{m.projects}</h3>
          {data.projects.map((p) => (
            <Item
              key={p.id}
              href={`/p/${p.slug}`}
              label={p.name}
              current={at === `p:${p.slug.toLowerCase()}`}
              icon={<ProjectMark project={p} />}
              count={p.open_count}
            />
          ))}
          <Item
            href="/projects"
            label={data.projects.length > 0 ? m.allProjects : m.joinProjects}
            current={at === "projects"}
            icon={<FoldersIcon className="g" aria-hidden="true" />}
          />
        </>
      ) : null}
      <div className="side-foot">
        {data ? (
          <Link
            href={agent ? "/settings/agents" : "/connect"}
            className="nv"
            title={agentLabel}
            aria-current={at === "agents" ? "page" : undefined}
          >
            <i className={cn("dot", !agent && "off")} aria-hidden="true" />
            <span>{agentLabel}</span>
          </Link>
        ) : null}
        {data ? (
          <Item
            href="/settings"
            label={m.settings}
            current={at === "settings"}
            icon={<SettingsIcon className="g" aria-hidden="true" />}
          />
        ) : null}
        {data?.is_admin ? (
          <Item
            href="/admin"
            label={m.admin}
            current={at === "admin"}
            icon={<ShieldIcon className="g" aria-hidden="true" />}
          />
        ) : null}
        {data ? (
          <div className="who">
            <Avatar person={data.viewer} viewer={data.viewer.handle} locale={locale} decorative />
            <span>{data.viewer.name}</span>
            <form action="/auth/logout" method="post">
              <button type="submit" title={m.logout}>
                {m.logout}
              </button>
            </form>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
