/**
 * Link chips (docs/ui/ds/pastel.md, "Link chip"): the app stores only the URL, so the chip's kind,
 * label and quiet second part are derived from it here. Pure: no network, never throws; anything it
 * cannot parse falls back to a `site` chip with the host (or the raw text).
 */

export const LINK_KINDS = [
  "pull_request",
  "pull_request_files",
  "issue",
  "workflow_run",
  "commit",
  "file",
  "repository",
  "sheet",
  "document",
  "presentation",
  "folder",
  "design",
  "video",
  "social",
  "image",
  "site",
] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export type LinkChip = { kind: LinkKind; label: string; sub?: string };

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|heic)$/i;
const SITE_PATH_MAX = 28;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function hostOf(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** `host` equals `domain` or is a subdomain of it. */
function isHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function github(parts: string[]): LinkChip | null {
  const [owner, repo, section, id, rest] = parts;
  if (!owner || !repo) return null;
  if (section === "pull" && id && /^\d+$/.test(id)) {
    return rest === "files"
      ? { kind: "pull_request_files", label: `${repo} #${id}`, sub: "arquivos" }
      : { kind: "pull_request", label: `${repo} #${id}` };
  }
  if (section === "issues" && id && /^\d+$/.test(id)) {
    return { kind: "issue", label: `${repo} #${id}` };
  }
  if (section === "actions" && id === "runs" && rest && /^\d+$/.test(rest)) {
    return { kind: "workflow_run", label: repo, sub: `run ${rest}` };
  }
  if (section === "commit" && id && /^[0-9a-f]{7,40}$/i.test(id)) {
    return { kind: "commit", label: repo, sub: id.slice(0, 7) };
  }
  if (section === "blob" && parts.length > 4) {
    return { kind: "file", label: repo, sub: decode(parts[parts.length - 1]) };
  }
  return { kind: "repository", label: `${owner}/${repo}` };
}

function google(host: string, parts: string[]): LinkChip | null {
  if (host === "docs.google.com") {
    if (parts[0] === "spreadsheets") return { kind: "sheet", label: "Planilha do Google" };
    if (parts[0] === "document") return { kind: "document", label: "Documento do Google" };
    if (parts[0] === "presentation") return { kind: "presentation", label: "Apresentação do Google" };
  }
  if (host === "drive.google.com" && parts[0] === "drive" && parts.includes("folders")) {
    return { kind: "folder", label: "Pasta no Drive" };
  }
  return null;
}

const VIDEO_HOSTS: [string, string][] = [
  ["youtube.com", "YouTube"],
  ["youtu.be", "YouTube"],
  ["vimeo.com", "Vimeo"],
  ["loom.com", "Loom"],
];

const SOCIAL_HOSTS: [string, string][] = [
  ["instagram.com", "Instagram"],
  ["x.com", "X"],
  ["twitter.com", "X"],
  ["warpcast.com", "Farcaster"],
  ["farcaster.xyz", "Farcaster"],
  ["tiktok.com", "TikTok"],
];

function cleanFileName(name: string): string {
  const base = decode(name).replace(IMAGE_EXT, "").replace(/[-_]+/g, " ").trim();
  return base || decode(name);
}

/** Kind, short label and optional second part of a link chip, from the URL alone. */
export function describeLink(url: string): LinkChip {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { kind: "site", label: url.trim() || url };
  }
  if (!parsed.hostname) return { kind: "site", label: url.trim() || url };
  const host = hostOf(parsed.hostname);
  const parts = parsed.pathname.split("/").filter(Boolean);

  if (host === "github.com") {
    const chip = github(parts);
    if (chip) return chip;
  }
  const g = google(host, parts);
  if (g) return g;

  if (isHost(host, "figma.com") && ["design", "file", "proto", "board"].includes(parts[0] ?? "")) {
    const name = parts[2] ? decode(parts[2]).replace(/-+/g, " ").trim() : "";
    return { kind: "design", label: name || "Arquivo no Figma", sub: "Figma" };
  }

  const video = VIDEO_HOSTS.find(([domain]) => isHost(host, domain));
  if (video) return { kind: "video", label: `Vídeo no ${video[1]}` };

  const social = SOCIAL_HOSTS.find(([domain]) => isHost(host, domain));
  if (social) {
    const reel = social[1] === "Instagram" && parts[0] === "reel";
    return { kind: "social", label: `${reel ? "Reel" : "Post"} no ${social[1]}` };
  }

  const last = parts[parts.length - 1];
  if (last && IMAGE_EXT.test(last)) {
    return { kind: "image", label: cleanFileName(last), sub: host };
  }

  const path = parsed.pathname.replace(/\/+$/, "");
  return path && path.length <= SITE_PATH_MAX
    ? { kind: "site", label: host, sub: decode(path) }
    : { kind: "site", label: host };
}
