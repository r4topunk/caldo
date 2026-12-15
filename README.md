# Caldo

A shared board your team updates by talking to its AI agents.

Each person works with their own agent (Claude Code, Cursor, Codex, any MCP client). The agent reads the board, proposes what to write ("start card WEB-12", "log this update with the PR link", "ask @ana to review"), the person says yes, and the board updates. The web app is read-first: a timeline of what happened, each person's day, projects, cards and objectives.

## What it does

- **MCP server with OAuth.** Agents connect to `/mcp` and sign in with GitHub; no plugin or skill to install. The rules and the daily routine (check-in, check-out, logging updates, asking before writing) travel with the connection as server instructions.
- **Cards with a lifecycle.** Inbox, todo, doing, waiting, done, discarded; owners and co-owners, requests and @mentions, card citations, sizes, stale and overdue rules.
- **Projects, workstreams and objectives.** Cards are addressed by ref (`ACME-42`), objectives by ref (`ACME-O1`) with a verifiable measure and an owner's verdict when they close.
- **Read-first web UI.** Activity timeline with search and facets, "My day", team, project pages, card pages, admin. Portuguese (default) and English, light and dark.
- **REST API.** Read-only `GET /api/v1/*` with personal tokens; OpenAPI 3.1 at `/api/v1/openapi.json`.
- **Agent members.** Headless agents (bots, scripts) get their own member and token, created by org admins.

## Stack

Next.js (App Router) · Hono (API, MCP, auth, OAuth) · Drizzle + Postgres · Zod contracts · Vitest with PGlite · Tailwind + shadcn/ui.

## Quick start

Requirements: Node 24, pnpm, a Postgres database, a GitHub OAuth app.

```sh
pnpm install
cp .env.example .env.local      # DATABASE_URL, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_SECRET, APP_URL
cp seed.example.json seed.json  # your organization, projects, and your GitHub login as admin
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- GitHub OAuth app callback: `http://localhost:3000/auth/github/callback`.
- `SESSION_SECRET`: `openssl rand -base64 32`.
- Sign in at http://localhost:3000 with the GitHub account named in `seed.json`.
- Optional demo data for local development: `pnpm db:seed:demo` (a fictional team and a week of cards).

### Connect an agent

Claude Code:

```sh
claude mcp add --scope user --transport http caldo http://localhost:3000/mcp
claude mcp login caldo
```

Steps for other clients are on `/connect`. Headless agents use a personal token from `/settings/agents`:

```json
{
  "mcpServers": {
    "caldo": {
      "type": "http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer [CALDO_TOKEN]" }
    }
  }
}
```

Then tell your agent "good morning" (check-in) or "log this in caldo".

## Deploy

Any Node host with Postgres works. The included CI (`.github/workflows/ci.yml`) runs typecheck, lint and the schema check on every push; production deploy through the Vercel CLI is opt-in (set `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` as repository variables and `VERCEL_TOKEN` and `DATABASE_URL` as secrets). Migrations run before the new version goes live, so keep them additive.

## Docs

- `AGENTS.md`: architecture rules, commands, where things live. Start here to contribute (it is also what coding agents read).
- `docs/03-spec.md`: the spec (data model, status rules, authorization matrix, MCP contracts).
- `DESIGN.md`: the design direction.

## License

MIT
