import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import Link from "next/link";
import { ConnectionList, TokenList } from "@/components/agents/lists";
import { CreateTokenForm } from "@/components/tokens/create-token-form";
import { LoadingNote } from "@/components/fallbacks";
import { GroupHeader, PageHead } from "@/components/ui-caldo";
import { messages, pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { listConnections } from "@/services/connections";
import { listTokens } from "@/services/tokens";
import { createTokenAction, disconnectAction, renameConnectionAction, revokeTokenAction } from "./actions";
import "./agents.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "agents") };
}

/** /settings/agents (app-v3.html "Agentes"): connected agents, a link to /connect, tokens. */
export default function AgentsPage() {
  return (
    <div className="agents">
      <Suspense fallback={<LoadingNote head="agents" />}>
        <AgentsContent />
      </Suspense>
    </div>
  );
}

async function AgentsContent() {
  const { ctx } = await requireUser();
  const now = new Date();
  const [{ connections }, { tokens }, locale] = await Promise.all([listConnections(ctx), listTokens(ctx), getLocale()]);
  const m = messages(locale).agents;
  const active = tokens.filter((t) => !t.revoked_at);

  return (
    <>
      <PageHead title={m.title} sub={m.sub} />
      <section className="grp">
        <GroupHeader label={m.connectedGroup} count={connections.length} locale={locale} />
        <ConnectionList
          connections={connections}
          now={now}
          action={disconnectAction}
          rename={renameConnectionAction}
          locale={locale}
        />
      </section>

      <section className="grp">
        <GroupHeader label={m.connectOther} locale={locale} />
        <p className="note">
          <Link href="/connect">{m.stepByStep}</Link>
        </p>
      </section>

      <section className="grp" id="tokens">
        <GroupHeader label={m.tokens} count={active.length} end={m.tokensEnd} locale={locale} />
        <TokenList tokens={active} now={now} action={revokeTokenAction} locale={locale} />
        <div className="panel">
          <CreateTokenForm action={createTokenAction} locale={locale} />
        </div>
      </section>
    </>
  );
}
