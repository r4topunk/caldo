/**
 * "Conectar outro agente" (app-v3.html, Agentes): one tab per client, chosen by ?client=.
 * Menu names and commands were checked against each client's docs on 2026-11-12:
 * ChatGPT (OpenAI developer mode docs), Claude (support.claude.com custom connectors),
 * Claude Code (code.claude.com/docs/en/mcp), Cursor (cursor.com/docs/context/mcp),
 * Codex (learn.chatgpt.com/docs/extend/mcp). Where a doc names no button, the step stays generic.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { CopyBlock } from "./copy-block";

export const CONNECT_CLIENTS = [
  { key: "claude-code", label: "Claude Code" },
  { key: "claude", label: "Claude" },
  { key: "chatgpt", label: "ChatGPT" },
  { key: "cursor", label: "Cursor" },
  { key: "codex", label: "Codex" },
  { key: "outro", label: null },
] as const;

export type ConnectClient = (typeof CONNECT_CLIENTS)[number]["key"];

export function pickClient(value: string | string[] | undefined): ConnectClient {
  const v = Array.isArray(value) ? value[0] : value;
  return CONNECT_CLIENTS.find((c) => c.key === v)?.key ?? CONNECT_CLIENTS[0].key;
}

function stepsPt(client: ConnectClient, address: string, url: ReactNode, locale: Locale): ReactNode[] {
  switch (client) {
    case "chatgpt":
      return [
        <>
          Em <b>Settings › Apps › Advanced settings</b>, ligue o <b>Developer mode</b>. Em workspaces
          Business, Enterprise e Edu, um admin precisa liberar antes.
        </>,
        <>
          Clique em <b>Create app</b>, cole o endereço e escolha autenticação <b>OAuth</b>.{url}
        </>,
        <>O ChatGPT abre o Caldo: entre com GitHub e autorize.</>,
        <>
          Num chat novo, clique em <b>+</b>, ative o Caldo e diga <code>check-in</code>.
        </>,
      ];
    case "claude":
      return [
        <>
          Em <b>Customize › Connectors</b>, clique em <b>+ Add</b> e <b>Add custom connector</b>.
        </>,
        <>
          Dê o nome Caldo, cole o endereço e clique em <b>Continue</b>.{url}
        </>,
        <>
          Mantenha o login padrão (<b>Use Claude&apos;s published identity</b>), clique em <b>Add</b>,
          entre com GitHub e autorize. Vale para web, desktop e celular.
        </>,
        <>
          Num chat, em <b>+ › Connectors</b>, ative o Caldo e diga <code>check-in</code>.
        </>,
      ];
    case "claude-code":
      return [
        <>
          No terminal, rode este comando. Ele adiciona o Caldo e abre o navegador para o login:
          <CopyBlock
            value={`claude mcp add --scope user --transport http caldo ${address} && claude mcp login caldo`}
            locale={locale}
          />
        </>,
        <>No navegador, entre com GitHub e clique em Autorizar.</>,
        <>
          Abra o Claude Code e diga <code>check-in</code>.
        </>,
      ];
    case "cursor":
      return [
        <>
          Em <code>~/.cursor/mcp.json</code> (ou <code>.cursor/mcp.json</code> do projeto), adicione o
          servidor:
          <CopyBlock value={JSON.stringify({ mcpServers: { caldo: { url: address } } })} locale={locale} />
        </>,
        <>Quando o Cursor pedir login no servidor caldo, entre com GitHub e autorize.</>,
        <>
          Diga <code>check-in</code>.
        </>,
      ];
    case "codex":
      return [
        <>
          No terminal:
          <CopyBlock value={`codex mcp add caldo --url ${address}`} locale={locale} />
        </>,
        <>
          Rode <code>codex mcp login caldo</code> e entre com GitHub.
        </>,
        <>
          Diga <code>check-in</code>.
        </>,
      ];
    case "outro":
      return [
        <>Qualquer cliente MCP com servidor remoto por HTTP serve. Use o endereço.{url}</>,
        <>
          Se o cliente pedir login, entre com GitHub. Se ele só aceitar um cabeçalho, crie um token
          abaixo.
        </>,
      ];
  }
}

function stepsEn(client: ConnectClient, address: string, url: ReactNode, locale: Locale): ReactNode[] {
  switch (client) {
    case "chatgpt":
      return [
        <>
          In <b>Settings › Apps › Advanced settings</b>, turn on <b>Developer mode</b>. In Business,
          Enterprise and Edu workspaces, an admin has to allow it first.
        </>,
        <>
          Click <b>Create app</b>, paste the address and pick <b>OAuth</b> authentication.{url}
        </>,
        <>ChatGPT opens Caldo: sign in with GitHub and authorize.</>,
        <>
          In a new chat, click <b>+</b>, turn on Caldo and say <code>check-in</code>.
        </>,
      ];
    case "claude":
      return [
        <>
          In <b>Customize › Connectors</b>, click <b>+ Add</b> and <b>Add custom connector</b>.
        </>,
        <>
          Name it Caldo, paste the address and click <b>Continue</b>.{url}
        </>,
        <>
          Keep the default sign-in (<b>Use Claude&apos;s published identity</b>), click <b>Add</b>, sign
          in with GitHub and authorize. It works on web, desktop and mobile.
        </>,
        <>
          In a chat, under <b>+ › Connectors</b>, turn on Caldo and say <code>check-in</code>.
        </>,
      ];
    case "claude-code":
      return [
        <>
          In the terminal, run this command. It adds Caldo and opens the browser to sign in:
          <CopyBlock
            value={`claude mcp add --scope user --transport http caldo ${address} && claude mcp login caldo`}
            locale={locale}
          />
        </>,
        <>In the browser, sign in with GitHub and click Authorize.</>,
        <>
          Open Claude Code and say <code>check-in</code>.
        </>,
      ];
    case "cursor":
      return [
        <>
          In <code>~/.cursor/mcp.json</code> (or the project&apos;s <code>.cursor/mcp.json</code>), add the
          server:
          <CopyBlock value={JSON.stringify({ mcpServers: { caldo: { url: address } } })} locale={locale} />
        </>,
        <>When Cursor asks you to sign in to the caldo server, sign in with GitHub and authorize.</>,
        <>
          Say <code>check-in</code>.
        </>,
      ];
    case "codex":
      return [
        <>
          In the terminal:
          <CopyBlock value={`codex mcp add caldo --url ${address}`} locale={locale} />
        </>,
        <>
          Run <code>codex mcp login caldo</code> and sign in with GitHub.
        </>,
        <>
          Say <code>check-in</code>.
        </>,
      ];
    case "outro":
      return [
        <>Any MCP client with a remote HTTP server works. Use the address.{url}</>,
        <>
          If the client asks you to sign in, sign in with GitHub. If it only takes a header, create a token
          below.
        </>,
      ];
  }
}

function steps(client: ConnectClient, address: string, locale: Locale): ReactNode[] {
  const url = <CopyBlock value={address} locale={locale} />;
  return locale === "en" ? stepsEn(client, address, url, locale) : stepsPt(client, address, url, locale);
}

/** Client tabs and steps; the tabs link to `path?client=…` on the page that shows them. */
export function ConnectSteps({
  client,
  address,
  path,
  locale,
}: {
  client: ConnectClient;
  address: string;
  path: string;
  locale: Locale;
}) {
  const m = messages(locale).connect;
  return (
    <div className="panel">
      <nav className="cl" aria-label={m.client}>
        {CONNECT_CLIENTS.map((c) => (
          <Link
            key={c.key}
            className="fb"
            href={c.key === CONNECT_CLIENTS[0].key ? path : `${path}?client=${c.key}`}
            aria-current={c.key === client ? "page" : undefined}
            scroll={false}
          >
            {c.label ?? m.other}
          </Link>
        ))}
      </nav>
      <ol className="steps">
        {steps(client, address, locale).map((step, i) => (
          <li key={i}>
            <div>{step}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
