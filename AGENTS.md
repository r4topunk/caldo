# Caldo

Human-agent coordination app. People talk to their own agent, the agent proposes writes through MCP, the person confirms, the board updates. Read `README.md`, then `docs/03-spec.md` (the spec; wins over the other docs).

## Architecture rules

1. **One service layer.** REST routes and MCP tools only parse input (Zod contracts in `src/contracts`), call a service, format output. Only services touch the database. Services call `can()` and the domain rules.
2. Service signature: `fn(ctx, input)`, `ctx = { db, actor: { userId, organizationId, client } }` (`src/services/context.ts`).
3. Errors are thrown as the domain error type from `src/domain/errors.ts` (codes `missing_fields`, `forbidden`, `not_found`, `invalid_value`, `undo_expired`) and serialized identically by REST and MCP. Error messages are English.
4. One `can()` authorization function (`src/domain/can.ts`), one test per matrix cell. No access to a project means `not_found`.
5. Migrations from the first commit. Every table carries `organization_id`.
6. The database is reachable only from the server. Env vars (`DATABASE_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`, `APP_URL`) are read lazily via `requireEnv()` in `src/lib/env.ts`, never at import or build time.
7. Code, comments and commits in English. UI copy in PT-BR (the default) and English: every visible string goes through a dictionary (`src/i18n/messages.ts`, or the screen's `words.ts`), and the English entry is added with the Portuguese one. The locale comes from `getLocale()` (`src/i18n/server.ts`) on the server and is passed down as a `locale` prop; Suspense fallbacks and error boundaries read the cookie with `useCookieLocale()`. Agent-facing text (MCP instructions, tool messages, domain error messages) is English; agents answer people in their own language. Light and dark themes through semantic tokens (`src/app/globals.css`); the theme follows the system. No hard-coded colors.
8. Do not add a protection before the problem is seen. Do not build v1/v2 items in v0.
9. Nothing organization-specific in the code: names of a real organization, its projects or people live in `seed.json` (git-ignored) and the database, never in source, tests or docs. Fixtures use the fictional org "Solar".

## Setup

Local steps (values stay in `.env.local`, which is git-ignored; never commit them):

```sh
pnpm install
cp .env.example .env.local
cp seed.example.json seed.json   # your org, projects, and your GitHub login as admin
# fill DATABASE_URL, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_SECRET
# (APP_URL=http://localhost:3000 for local dev; SESSION_SECRET = output of: openssl rand -base64 32)
pnpm db:migrate
pnpm db:seed
pnpm dev
```

1. Sign in with GitHub at http://localhost:3000 (it lands on `/feed`). The first login whose GitHub login matches `admin.handle` in `seed.json` attaches to the seeded admin.
2. Connect an agent with OAuth: give the client the address and sign in with GitHub when it asks. For Claude Code: `claude mcp add --scope user --transport http caldo http://localhost:3000/mcp && claude mcp login caldo` (opens the browser). Per-client steps are on http://localhost:3000/connect; the sidebar links there while the person has no agent connected.
3. Headless agents and scripts use a personal token instead: create one under Tokens at http://localhost:3000/settings/agents (shown once; copy it), then configure the client (replace the placeholder, never paste a real token into a file in the repo):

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

## Commands (pnpm)

| Command | What it does |
|---|---|
| `pnpm dev` / `build` / `start` | Next.js |
| `pnpm typecheck` | `next typegen` then `tsc --noEmit` |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest (`vitest run`) |
| `pnpm db:generate` | Generate a migration from `src/db/schema.ts` |
| `pnpm db:migrate` | Apply migrations to `DATABASE_URL` |
| `pnpm db:check` | Fails when the schema has an unmigrated diff (non-mutating) |
| `pnpm db:seed` | Seed organization, projects, admin from `seed.json` (or `SEED_FILE`) |
| `pnpm db:seed:demo` | Local development only: fictional team, projects and a demo week of cards for the feed; the admin is `admin` from `seed.json` when present (refuses `NODE_ENV=production`, idempotent) |

CI runs typecheck, lint and db:check on every push and PR (`.github/workflows/ci.yml`). The test suite runs once a day on main, only when main changed since the last green run, or by hand (`.github/workflows/tests.yml`), so run `pnpm test` locally: typecheck, lint, test, db:check and `pnpm build` must pass before a commit lands. Deploy is opt-in: when the repository variable `VERCEL_PROJECT_ID` is set, a push to main, after the checks pass, applies migrations to production (`DATABASE_URL` secret) and then deploys through the Vercel CLI (`VERCEL_TOKEN` secret, `VERCEL_ORG_ID` variable). Keep migrations additive: they run while the previous version still serves traffic.

## Where things live

```
src/db/        schema.ts, migrations/, client.ts (lazy postgres-js, getDb()), testing.ts (createTestDb()), types.ts (Db), seed.ts, seed-demo.ts (local demo data)
src/domain/    status.ts (requirements), can.ts, size.ts, errors.ts, link.ts (describeLink: URL to link chip), open-card.ts (OPEN_STATUSES, stale and overdue rules: the only copy), workstream.ts (workstreamSlug), objective.ts (objective refs, default period, closing and stalled rules)
src/services/  context.ts (Ctx, clock ctx.now), cards.ts, events.ts (appendEvent; happened_on: resolveHappenedOn, eventAtSql), checkin.ts, attention.ts (read-only queue + queries shared with check_in), feed.ts (event feed), activity.ts (/feed timeline: search, facets, views), project-feed.ts (feed by project and card), sidebar.ts (shell sidebar: projects with open counts, attention count, agent status), person-day.ts (Meu dia, /u/:handle, Time), project-page.ts (/p/:slug), card-query.ts (/cards), card-page.ts (/c/:ref), workstreams.ts (resolve and list a project's workstreams, "frentes"), projects.ts (Projetos directory: list, join, leave; private projects), objectives.ts (objectives: create/update/close, review_objectives, check_in closing list, card link checks, objective read models), admin/ (Administração: people, agents (agent members and their tokens), projects, workstreams, org, agent-state), oauth.ts (MCP OAuth server), connections.ts (OAuth connections; latestAgentUse)
src/i18n/      locale.ts (Locale, cookie, parseLocale), server.ts (getLocale: user setting, else cookie), client.tsx (useCookieLocale, HtmlLang), messages.ts (shared UI copy, PT-BR and English)
src/contracts/ Zod schemas shared by REST and MCP
src/server/api/openapi.ts  OpenAPI 3.1 for the read-only GET routes, served at /api/v1/openapi.json; add a new GET route to DOCUMENTED_ROUTES or UNDOCUMENTED_GET_ROUTES (openapi.test.ts enforces it)
src/server/    mcp/instructions.ts holds every agent-facing text (rules, routine, confirmation format, error handling, prompts; no client-side skill); app.ts composes api/ (/api/v1), mcp/ (/mcp), auth/ (/auth), oauth/ (/oauth and /.well-known); handlers.ts adapts to Next
src/app/       Next pages; api/v1, mcp, auth, oauth and .well-known catch-all route.ts files mount the Hono app; oauth/consent is the consent page; (app)/layout.tsx is the sidebar shell; caldo.css holds every app-v3 class
src/components/shell/     sidebar.tsx (markup + activeItem), active-sidebar.tsx (aria-current via usePathname), client-name.ts
src/components/ui-caldo/  shared screen pieces: PageHead, Panel, Group/GroupHeader, OpenCardRow, Tabs (URL param), TableShell, SayToAgent
src/components/feed/      activity timeline (/feed) and card page, marks (Avatar, ProjectMark), StatusMark/StatusChip
src/components/{me,project,projects,cards,admin,agents}/  one folder per screen (Meu dia + Time, Projeto, Projetos, Cards, Administração, Agentes)
src/components/ui/  ShadCN components
scripts/       db-check.ts, seed.ts, seed-demo.ts (local tooling only)
```

## Conventions

- Drizzle uses `casing: "snake_case"` everywhere (config, client, testing, db:check): declare columns with camelCase keys or explicit names, they map to snake_case.
- Tests use PGlite with the real migrations: `const db = await createTestDb()` from `src/db/testing.ts`; the result is assignable to `Db`. Tests live next to the code as `*.test.ts`; the `@/` alias works.
- Only `src/server/app.ts` should know the full URL layout; sub-apps (`api`, `mcp`, `auth`) are mounted at their prefix.
- Services take the time from `ctx.now` (defaults to the system clock); tests and the demo seed inject it to write history in the past.
- `pnpm db:seed:demo` is local tooling: it writes through the services, dates everything relative to today, and never runs in production. Reset the database to move its dates.
- Scripts load `.env.local` when it exists. Never write secret values into files or chat; use placeholders.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

Note: `cacheComponents` is on (create-next-app default). Pages that read request data (cookies, headers) must do it inside a `<Suspense>` boundary; see `node_modules/next/dist/docs/01-app/guides/authentication-with-cache-components.md`.
