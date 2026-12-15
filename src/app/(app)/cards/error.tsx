"use client";

import { PageError } from "@/components/me/states";

/** The query failed: says so, never looks like an empty result, offers a retry. */
export default function CardsError({ error, retry }: { error: unknown; retry: () => void }) {
  return <PageError error={error} retry={retry} title={(m) => m.errors.cards} />;
}
