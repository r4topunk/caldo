"use client";

import { PageError } from "@/components/me/states";

/** The project failed to load: the sidebar stays usable, the page offers a retry. */
export default function ProjectError({ error, retry }: { error: unknown; retry: () => void }) {
  return <PageError error={error} retry={retry} title={(m) => m.errors.project} />;
}
