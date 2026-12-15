"use client";

import { PageError } from "@/components/me/states";

export default function ProjectsError({ error, retry }: { error: unknown; retry: () => void }) {
  return <PageError error={error} retry={retry} title={(m) => m.errors.page(m.errors.projects)} />;
}
