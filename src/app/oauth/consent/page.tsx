import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentUser } from "@/app/_lib/session";
import { AuthorizeParams } from "@/contracts/oauth";
import { LoadingNote } from "@/components/fallbacks";
import { getDb } from "@/db/client";
import type { Locale } from "@/i18n/locale";
import { messages, pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { appOrigin } from "@/server/auth/config";
import { CONNECTION_NICKNAME_MAX } from "@/contracts/oauth";
import {
  defaultNickname,
  membershipOf,
  validateAuthorizationRequest,
  type AuthorizationRequest,
} from "@/services/oauth";
import "./consent.css";

// same-origin, not no-referrer: with no-referrer browsers send `Origin: null` on the consent form
// POST and the same-origin check in POST /oauth/authorize refuses it. same-origin still keeps the
// authorization query out of cross-origin requests.
export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "connect"), referrer: "same-origin" };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Consent for MCP OAuth (A4). GET /oauth/authorize sends the signed-in person here with the same
 * query; the form posts back to POST /oauth/authorize, which validates everything again.
 */
export default function ConsentPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="consent">
      <div className="brand">
        <i aria-hidden />
        Caldo
      </div>
      <Suspense fallback={<LoadingNote />}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function firstValues(raw: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value !== undefined) out[k] = value;
  }
  return out;
}

/** Where the browser goes after approving: the host for web URLs, the scheme for a native app. */
function destination(redirectUri: string): { label: string; local: boolean } {
  const url = new URL(redirectUri);
  if (url.protocol === "http:" || url.protocol === "https:") {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return { label: url.host, local };
  }
  return { label: `${url.protocol}//${url.host}`, local: true };
}

/**
 * An error. When the client and redirect URI are known (`back`), the person may send the error back
 * to the agent, which shows where it goes; the POST validates again and redirects only then.
 */
function Problem({
  message,
  back,
  locale,
}: {
  message: string;
  back?: { params: AuthorizeParams; to: string };
  locale: Locale;
}) {
  const m = messages(locale).consent;
  return (
    <section className="panel pad">
      <h1>{m.cantConnect}</h1>
      <p>{message}</p>
      {back ? (
        <form method="post" action="/oauth/authorize" className="acts">
          {Object.entries(back.params).map(([k, v]) =>
            v === undefined ? null : <input key={k} type="hidden" name={k} value={v} />,
          )}
          <button type="submit" name="decision" value="deny" className="btn sec">
            {m.back(back.to)}
          </button>
        </form>
      ) : (
        <p className="note">{m.retryHint}</p>
      )}
    </section>
  );
}

async function Consent({ searchParams }: { searchParams: SearchParams }) {
  const raw = firstValues(await searchParams);
  const session = await currentUser();
  if (!session) {
    redirect(`/oauth/authorize?${new URLSearchParams(raw).toString()}`);
  }
  const params = AuthorizeParams.parse(raw);
  const locale = await getLocale();
  const db = getDb();
  const outcome = await validateAuthorizationRequest({ db, issuer: appOrigin() }, params);
  if (!outcome.ok) {
    const back =
      "redirect" in outcome && params.redirect_uri
        ? { params, to: destination(params.redirect_uri).label }
        : undefined;
    return <Problem message={outcome.message} back={back} locale={locale} />;
  }
  const member = await membershipOf(db, session.user.id);
  return (
    <ConsentForm
      request={outcome.request}
      params={params}
      handle={session.user.handle}
      member={!!member}
      suggestedNickname={defaultNickname(outcome.request.client.clientName, new Date())}
      locale={locale}
    />
  );
}

function ConsentForm({
  request,
  params,
  handle,
  member,
  suggestedNickname,
  locale,
}: {
  request: AuthorizationRequest;
  params: AuthorizeParams;
  handle: string;
  member: boolean;
  suggestedNickname: string;
  locale: Locale;
}) {
  const m = messages(locale).consent;
  const { client } = request;
  const dest = destination(request.redirectUri);
  const identity = client.kind === "metadata_document" ? new URL(client.clientId).host : m.autoRegistered;

  return (
    <section className="panel pad">
      <h1>{m.title(client.clientName)}</h1>
      <p>
        <b>{client.clientName}</b> {m.wants} (@{handle}). {m.eachRecord} <span className="mono">via</span>{" "}
        {m.andAgentName}
      </p>
      <dl className="kv wide">
        <dt>{m.agent}</dt>
        <dd>
          {client.clientName}
          {client.kind === "registered" ? <span className="mut">{m.selfNamed}</span> : null}
        </dd>
        <dt>{m.identifiedBy}</dt>
        <dd className="mono">{identity}</dd>
        <dt>{m.returnsTo}</dt>
        <dd className="mono">{dest.label}</dd>
      </dl>
      {dest.local ? <p className="note warn">{m.localWarn}</p> : null}
      {member ? null : <p className="note warn">{m.noOrg}</p>}
      <p className="note warn">{m.authorshipWarn(handle)}</p>
      <form method="post" action="/oauth/authorize">
        {Object.entries(params).map(([k, v]) =>
          v === undefined ? null : <input key={k} type="hidden" name={k} value={v} />,
        )}
        {member ? (
          <label className="nick">
            <span>{m.nicknameLabel}</span>
            <input
              name="nickname"
              maxLength={CONNECTION_NICKNAME_MAX}
              placeholder={suggestedNickname}
              autoComplete="off"
            />
            <span className="mut">{m.nicknameHint(suggestedNickname)}</span>
          </label>
        ) : null}
        <div className="acts">
          {member ? (
            <button type="submit" name="decision" value="approve" className="btn">
              {m.approve}
            </button>
          ) : null}
          <button type="submit" name="decision" value="deny" className="btn sec">
            {member ? m.deny : m.backToAgent}
          </button>
        </div>
      </form>
      <p className="note">{m.disconnectLater}</p>
    </section>
  );
}
