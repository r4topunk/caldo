# Demo recording kit

Local tooling that regenerates the README GIFs in `docs/media/`. It drives the real app and the real `/mcp` endpoint
against the fictional "Solar" demo org. Nothing here ships with the app, and no token or session value is ever written to disk.

## TL;DR

```sh
# 1. app + database running (pnpm dev on :3200, Postgres container "caldo-oss-postgres"), demo seeded
# 2. one-time tool install (separate from the app's package.json)
cd scripts/demo && npm install && npx playwright install chromium && cd ../..
# 3. record all six scenes on one fresh dataset
node scripts/demo/record.mjs --reset --final-reset
```

`--reset` drops and re-seeds the database first (`db:migrate` + `db:seed:demo`) and sets every user's locale to `en`
(the web UI follows the user's stored locale once signed in; the `caldo_locale` cookie alone is not enough).
`--final-reset` leaves the database in the initial demo state when it is done. Other flags: `--only 3,4` (scenes to record;
the data must already be in the state the previous scenes leave), `--fps 12`, `--keep-video` (keeps the captured JPEG frames in `.work/`).
Env: `CALDO_URL` (default `http://localhost:3200`), `PG_CONTAINER`, `FFMPEG`, `FRAMES_DIR` (review frames, default `.work/frames`).

Scenes must be recorded in order 1 to 6 on one dataset: each continues from the state the previous one left (BIRCH-3 moves
inbox -> doing -> done, SOLAR-3 gets a PR link then waits on SOLAR-4). Run long recordings in chunks if your shell has a command timeout
(`--reset --only 1,2,3`, then `--only 4,5,6`, then reset by hand).

## Files

| File | What it is |
|---|---|
| `scenes.json` | Storyboard data: id, output file, title, caption, target duration, person, start page, and the chat text for each scene. |
| `record.mjs` | The runner. Mints credentials, warms every page (Next dev compiles on first hit), then per scene: opens the harness in Chromium, captures frames, makes the real MCP calls on cue and encodes the GIF. |
| `harness.html` | Served by a Playwright route at `/__demo/harness.html` on the app origin, so its two iframes are same-origin with the app (cookies apply and highlights can read the app DOM). Left pane: neutral dark "your agent" chat replay. Right pane: the app. `?mode=ui` makes the app full-bleed with a visible cursor. |
| `auth.ts` | Mints a signed `caldo_session` cookie or a personal MCP token for a seeded user without GitHub (refuses `NODE_ENV=production`). |

## How a scene runs

1. Credentials: `auth.ts session ana`, `auth.ts session diego`, `auth.ts token ana claude-code`, held in memory only. An `initialize` call with the token marks the agent as connected so the "agent not connected" banner is gone.
2. The page is 1440x810 (agent scenes: chat 560 px, app 880 px) or 1280x800 (UI scene). The Next.js dev indicator and scrollbars are hidden with injected CSS (no app change).
3. Frames come from a CDP screencast (JPEG q95) stamped with wall-clock time, so the timeline is exact and text stays clean. ffmpeg turns them into a GIF (`palettegen` + `paletteuse`, 12 fps, 1280 px wide). If a GIF exceeds 6 MB the encoder walks a ladder (fewer colours, no dither, `gifsicle --lossy`, 10 fps, narrower) until it fits.
4. Every write is a real JSON-RPC `tools/call`; the runner throws if the response is an error, and the chat tool line and result line are rendered from the real call and response. The chat prose is the scripted wording.
5. Highlights are 2 px accent outlines placed over real elements in the app (found by text or CSS selector); the UI tour uses a visible cursor and real clicks.

## Re-recording and tuning

- Dates in the demo are relative to the recording day; `RECHECK_DAY` (scene 4) is computed at run time as the next Thursday in America/Sao_Paulo. Idle-day counts depend on the weekday.
- The demo seed writes card titles in Portuguese, so quoted titles in the English chat are Portuguese. Refs and calls do not depend on the language.
- Seed events dated today are compressed to end 20 minutes before the run, so they never sit in the future.
- Poster PNGs (`docs/media/<id>.png`) and review frames are cut from the GIFs by `record.mjs`. Note that the last frame of a GIF is only reachable with `-vf select=eq(n\,<last>)`, not `-ss`.
