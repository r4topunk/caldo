import type { Person, ProjectRef } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { FallbackImg } from "./fallback-img";
import { initials } from "./words";

/** "ralf (você)" for the viewer, "Revisor (agente)" for an agent member, the name for everyone else. */
export function personLabel(p: Person, locale: Locale, viewer?: string): string {
  const m = messages(locale).feed;
  if (p.handle === viewer) return `${p.name}${m.youSuffix}`;
  return p.is_agent ? `${p.name}${m.agentSuffix}` : p.name;
}

/** The "agente" badge next to an agent member's name; nothing for a person. */
export function AgentBadge({ person, locale }: { person: Person; locale: Locale }) {
  if (!person.is_agent) return null;
  return <span className="role agent-tag">{messages(locale).feed.agentBadge}</span>;
}

/**
 * A person's photo (round; an agent member's is a rounded square), initials underneath as the
 * fallback. The viewer gets the brand ring.
 * `decorative` when a control around it already carries the name.
 */
export function Avatar({
  person,
  viewer,
  locale,
  size = "md",
  decorative = false,
}: {
  person: Person;
  viewer?: string;
  locale: Locale;
  size?: "md" | "lg";
  decorative?: boolean;
}) {
  const me = person.handle === viewer;
  const label = personLabel(person, locale, viewer);
  return (
    <span
      className={cn("av", me && "me", size === "lg" && "lg", person.is_agent && "agent")}
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label, title: label })}
    >
      <span aria-hidden="true">{initials(person.name)}</span>
      {person.avatar_url ? <FallbackImg src={person.avatar_url} size={size === "lg" ? 26 : 20} /> : null}
    </span>
  );
}

/** Overlapping photos of who acted. */
export function AvatarStack({ people, viewer, locale }: { people: Person[]; viewer?: string; locale: Locale }) {
  return (
    <span className="stack">
      {people.map((p) => (
        <Avatar key={p.handle} person={p} viewer={viewer} locale={locale} />
      ))}
    </span>
  );
}

/**
 * The project's icon in a rounded square (never round: a person is round), or its first letter on
 * the neutral tag fill. Decorative unless `named` (then the project name is its accessible name).
 */
export function ProjectMark({
  project,
  size = "md",
  named,
}: {
  project: Pick<ProjectRef, "name" | "icon_url">;
  size?: "sm" | "md" | "lg";
  /** Exposes the mark as an image named "Projeto X" in this locale; otherwise it is decorative. */
  named?: Locale;
}) {
  const px = size === "lg" ? 28 : size === "sm" ? 16 : 20;
  return (
    <span
      className={cn("pi", size !== "md" && size)}
      {...(named
        ? { role: "img", "aria-label": messages(named).feed.project_(project.name), title: project.name }
        : { "aria-hidden": true })}
    >
      <span aria-hidden="true">{project.name.slice(0, 1).toUpperCase()}</span>
      {project.icon_url ? <FallbackImg src={project.icon_url} size={px} /> : null}
    </span>
  );
}

/** A person's name in a sentence: bold, or "você" in the brand color for the viewer. */
export function PersonName({ person, viewer, locale }: { person: Person; viewer?: string; locale: Locale }) {
  return person.handle === viewer ? (
    <span className="you">{messages(locale).common.you}</span>
  ) : (
    <>
      <b className="who">{person.name}</b>
      <AgentBadge person={person} locale={locale} />
    </>
  );
}
