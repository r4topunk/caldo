"use client";

import { PageError } from "@/components/me/states";

/** The feed failed to load: says so, never looks like an empty feed, offers a retry. */
export default function FeedError({ error, retry }: { error: unknown; retry: () => void }) {
  return <PageError error={error} retry={retry} title={(m) => m.errors.feed} />;
}
