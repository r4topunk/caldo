"use client";

import { CardsCrumb } from "@/components/fallbacks";
import { PageError } from "@/components/me/states";

/** The card failed to load: the way back to the cards query stays usable. */
export default function CardError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <PageError error={error} retry={retry} title={(m) => m.errors.card}>
      <CardsCrumb />
    </PageError>
  );
}
