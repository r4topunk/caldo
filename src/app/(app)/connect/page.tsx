import { CheckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { AutoRefresh } from "@/components/agents/auto-refresh";
import { ConnectSteps, pickClient } from "@/components/agents/connect-steps";
import { relativeTime } from "@/components/feed/format";
import { clientName } from "@/components/shell/client-name";
import { LoadingNote } from "@/components/fallbacks";
import { PageHead } from "@/components/ui-caldo";
import { messages, pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { appOrigin } from "@/server/auth/config";
import { latestAgentUse } from "@/services/connections";
import "../settings/agents/agents.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "connect") };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * /connect: the one place that teaches how to connect an agent. Meu dia and the sidebar send people
 * here while they have no agent. Until one connects, the page refreshes itself, so the person sees
 * the connection land right after authorizing in the browser.
 */
export default function ConnectPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="agents connect">
      <Suspense fallback={<LoadingNote head="connect" />}>
        <ConnectContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ConnectContent({ searchParams }: { searchParams: SearchParams }) {
  const { ctx } = await requireUser();
  const client = pickClient((await searchParams).client);
  const [agent, locale] = await Promise.all([latestAgentUse(ctx), getLocale()]);
  const m = messages(locale).connect;
  const now = new Date();

  return (
    <>
      <PageHead title={m.title} sub={m.sub} />
      {agent ? (
        <div className="conn-state conn-ok" role="status">
          <CheckIcon className="g" aria-hidden="true" />
          <span>
            <b>{m.connected(clientName(agent.client_label, locale))}</b> ·{" "}
            {m.used(relativeTime(agent.last_used_at, now, locale))} <code>check-in</code> {m.toYourAgent}
          </span>
          <Link href="/settings/agents">{m.seeConnections}</Link>
        </div>
      ) : (
        <div className="conn-state" role="status">
          <i className="dot off" aria-hidden="true" />
          <span>{m.waiting}</span>
          <AutoRefresh />
        </div>
      )}

      <ConnectSteps client={client} address={`${appOrigin()}/mcp`} path="/connect" locale={locale} />

      <p className="note">
        {m.rules} <Link href="/settings/agents#tokens">{m.token}</Link>.
      </p>
    </>
  );
}
