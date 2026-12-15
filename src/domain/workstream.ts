/**
 * Workstreams ("frentes"): long-lived lines of work inside a project. The slug is derived from
 * the name so "Portal", "portal" and "pórtal" all name the same workstream.
 */

/** "Tesouro & Grants" -> "tesouro-grants"; empty when the name has no letter or digit. */
export function workstreamSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}
