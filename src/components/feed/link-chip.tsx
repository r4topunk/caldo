import {
  CircleDotIcon,
  CirclePlayIcon,
  FileCodeIcon,
  FileDiffIcon,
  FileTextIcon,
  FolderIcon,
  GitCommitHorizontalIcon,
  GitPullRequestIcon,
  GlobeIcon,
  ImageIcon,
  PenToolIcon,
  SheetIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import type { LinkChip as LinkChipData } from "@/contracts";
import type { LinkKind } from "@/domain/link";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/locale";
import { feedWords, safeUrl } from "./words";

/** Lucide icon by link kind (no brand logos: a generic icon by what the link is). */
export const LINK_ICONS: Record<LinkKind, LucideIcon> = {
  pull_request: GitPullRequestIcon,
  pull_request_files: FileDiffIcon,
  issue: CircleDotIcon,
  workflow_run: WorkflowIcon,
  commit: GitCommitHorizontalIcon,
  file: FileCodeIcon,
  repository: GlobeIcon,
  sheet: SheetIcon,
  document: FileTextIcon,
  presentation: FileTextIcon,
  folder: FolderIcon,
  design: PenToolIcon,
  video: CirclePlayIcon,
  social: ImageIcon,
  image: ImageIcon,
  site: GlobeIcon,
};

/**
 * A link derived from its URL: icon, short label, quiet second part. The full URL is the title and
 * the end of the accessible name; it opens in a new tab without a referrer.
 */
export function LinkChip({ chip, locale }: { chip: LinkChipData; locale: Locale }) {
  const href = safeUrl(chip.url);
  const Icon = LINK_ICONS[chip.kind];
  const text = feedWords(locale).chipText(chip);
  const body = (
    <>
      <Icon className="ic" aria-hidden="true" />
      <span>{text.label}</span>
      {text.sub ? <small className={cn(chip.kind === "commit" && "mono")}>{text.sub}</small> : null}
    </>
  );
  if (!href) return <span className="lnk">{body}</span>;
  return (
    <a
      className="lnk"
      href={href}
      title={chip.url}
      aria-label={feedWords(locale).linkName(chip)}
      target="_blank"
      rel="noreferrer"
    >
      {body}
    </a>
  );
}
