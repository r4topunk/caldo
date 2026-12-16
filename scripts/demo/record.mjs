#!/usr/bin/env node
/**
 * Records the README demo GIFs against a local OCA (default http://localhost:3200).
 * LOCAL DEMO TOOLING: it mints sessions/tokens for the seeded fictional org and never writes them to disk.
 *
 *   node scripts/demo/record.mjs --reset              reset the DB to the demo seed, then record scenes 1-6 in order
 *   node scripts/demo/record.mjs --only 3,4           record only some scenes (the data must already be in the right state)
 *   node scripts/demo/record.mjs --final-reset        reset the DB again at the end (leaves the initial demo state)
 *
 * See scripts/demo/README.md.
 */
import { chromium } from "playwright";
import { execFileSync, execSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, rmSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../..");
const BASE = process.env.OCA_URL ?? "http://localhost:3200";
const FFMPEG = process.env.FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const WORK = join(HERE, ".work");
const FRAMES = process.env.FRAMES_DIR ?? join(WORK, "frames");
const MEDIA = join(REPO, "docs/media");
const PG = process.env.PG_CONTAINER ?? "oca-postgres";
const PSQL = `psql -U ${process.env.PG_USER ?? "oca"} -d ${process.env.PG_DB ?? "oca"}`;
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const only = opt("only")?.split(",").map((s) => s.trim());
const FPS = Number(opt("fps") ?? 12);
const keepVideo = flag("keep-video");

const story = JSON.parse(readFileSync(join(HERE, "scenes.json"), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd, o = {}) => execSync(cmd, { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...o }).trim();
const authCli = (kind, handle, label) =>
  execFileSync("npx", ["tsx", "--env-file=.env.local", "scripts/demo/auth.ts", kind, handle, ...(label ? [label] : [])], { cwd: REPO, encoding: "utf8" }).trim();

/* ---------------------------------------------------------------- reset */
function resetDb() {
  console.log("[reset] dropping schemas, migrating, seeding the demo");
  sh(`docker exec ${PG} ${PSQL} -c 'drop schema if exists drizzle cascade; drop schema public cascade; create schema public;'`);
  sh("pnpm db:migrate");
  sh("pnpm db:seed:demo");
}
const setLocaleEn = () =>
  sh(`docker exec ${PG} ${PSQL} -c "update \\"user\\" set locale='en'"`);

/* ---------------------------------------------------------------- MCP client (real calls) */
const callLog = [];
let TOKEN = null; // ana's personal token, held in memory only
async function rpc(method, params, token = TOKEN) {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Math.floor(Math.random() * 1e9), method, params }),
  });
  let text = await res.text();
  if (text.startsWith("event:") || text.includes("\ndata:")) text = text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).pop();
  const json = JSON.parse(text);
  if (!res.ok || json.error) throw new Error(`rpc ${method} failed: ${text.slice(0, 500)}`);
  return json.result;
}
async function mcpCall(scene, name, a) {
  const t0 = Date.now();
  const result = await rpc("tools/call", { name, arguments: a });
  const entry = { scene, tool: name, arguments: a, ms: Date.now() - t0, ok: !result.isError, text: result.content?.[0]?.text?.split("\n")[0]?.slice(0, 160) };
  callLog.push(entry);
  console.log(`  [mcp] ${name} ${JSON.stringify(a).slice(0, 140)} -> ${entry.ok ? "ok" : "ERROR"} ${entry.text ?? ""}`);
  if (result.isError) throw new Error(`MCP ${name} returned an error: ${JSON.stringify(result).slice(0, 600)}`);
  return result;
}

/* Compact `{key: "value"}` rendering for the chat tool line. */
function compact(a) {
  const keys = Object.keys(a);
  if (!keys.length) return "{}";
  const fmt = (v) => {
    if (typeof v === "string") return JSON.stringify(v.length > 26 ? v.slice(0, 24) + "…" : v);
    return JSON.stringify(v);
  };
  return "{" + keys.map((k) => `${k}: ${fmt(a[k])}`).join(", ") + "}";
}
const SUMMARY = {
  check_in: (r) => {
    const s = r.structuredContent;
    return `${s.new_requests.length} new request, ${s.mine.length} mine, ${s.stale.length} stale, attention ${s.attention_count}`;
  },
  search_cards: (r) => {
    const s = r.structuredContent;
    return s.total ? `${s.total} card(s): ${s.cards.map((c) => `${c.ref} ${c.status}`).join(", ")}` : "0 cards";
  },
};
const summarize = (name, r) => (SUMMARY[name] ? SUMMARY[name](r) : (r.content?.[0]?.text ?? "ok").split("\n")[0].slice(0, 110));

/* ---------------------------------------------------------------- scene runner */
let browser;
const cookiesFor = (session) => [
  { name: "oca_session", value: session, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" },
  { name: "oca_locale", value: "en", domain: "localhost", path: "/", sameSite: "Lax" },
];
const HIDE_DEV_UI = () => {
  const css = "nextjs-portal{display:none!important} html{scrollbar-width:none} ::-webkit-scrollbar{display:none}";
  const add = () => {
    if (document.head && !document.getElementById("__demo_css")) {
      const s = document.createElement("style"); s.id = "__demo_css"; s.textContent = css; document.head.appendChild(s);
    }
  };
  add();
  document.addEventListener("DOMContentLoaded", add);
  new MutationObserver(add).observe(document, { childList: true, subtree: true });
};

async function newScene(sc, sessions, { mode }) {
  const size = mode === "ui" ? { width: 1280, height: 800 } : { width: 1440, height: 810 };
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  await ctx.addCookies(cookiesFor(sessions[sc.as]));
  await ctx.addInitScript(HIDE_DEV_UI);
  const harness = readFileSync(join(HERE, "harness.html"), "utf8");
  await ctx.route(`${BASE}/__demo/harness.html*`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: harness }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", String(e).slice(0, 200)));
  await page.goto(`${BASE}/__demo/harness.html?mode=${mode}`);
  await page.waitForFunction(() => window.harnessReady);
  await page.evaluate((p) => window.ui.go(p), sc.start);
  // Frame capture: CDP screencast (JPEG q95) stamped with wall-clock time. Much cleaner than Playwright's VP8 video,
  // and the timestamps give an exact timeline (no offset guessing).
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", (f) => {
    frames.push({ t: Date.now(), data: f.data });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, everyNthFrame: 1 });
  await sleep(300);
  const t0 = Date.now();
  frames.push({ t: t0, data: (await page.screenshot({ type: "jpeg", quality: 95 })).toString("base64") });
  const at = async (s) => { const w = t0 + s * 1000 - Date.now(); if (w > 0) await sleep(w); };
  return { ctx, page, cdp, frames, t0, at, size, ev: (fn, arg) => page.evaluate(fn, arg) };
}

async function finishScene(sc, S) {
  const tEnd = Date.now() + 300;
  await sleep(300);
  await S.cdp.send("Page.stopScreencast").catch(() => {});
  const total = (tEnd - S.t0) / 1000;
  await S.ctx.close();
  const out = join(REPO, sc.file);
  mkdirSync(MEDIA, { recursive: true });
  mkdirSync(FRAMES, { recursive: true });
  // Write the frames and a concat list with real durations (variable frame rate in, constant fps out).
  const fdir = join(WORK, "frames-" + sc.id);
  rmSync(fdir, { recursive: true, force: true });
  mkdirSync(fdir, { recursive: true });
  const kept = S.frames.filter((f) => f.t >= S.t0).sort((x, y) => x.t - y.t); // frames from t0 on
  const list = [];
  kept.forEach((f, i) => {
    const name = `f${String(i).padStart(5, "0")}.jpg`;
    writeFileSync(join(fdir, name), Buffer.from(f.data, "base64"));
    const next = i + 1 < kept.length ? kept[i + 1].t : tEnd;
    list.push(`file '${name}'`, `duration ${Math.max(0.001, (next - f.t) / 1000).toFixed(4)}`);
  });
  list.push(`file 'f${String(kept.length - 1).padStart(5, "0")}.jpg'`);
  writeFileSync(join(fdir, "list.txt"), list.join("\n"));
  const webm = join(fdir, "list.txt");
  const dur = total;
  console.log(`  captured ${kept.length} frames over ${total.toFixed(1)}s`);
  const scaleW = Math.min(1280, S.size.width);
  // Quality ladder: keep 1280 px wide and >= 10 fps; trade colours, dither and gifsicle --lossy first, width last, until <= 6 MB.
  const LIMIT = 6_000_000;
  const tries = [
    { fps: FPS, w: scaleW, colors: 128, dither: "bayer:bayer_scale=5", lossy: 0 },
    { fps: FPS, w: scaleW, colors: 128, dither: "bayer:bayer_scale=4", lossy: 40 },
    { fps: FPS, w: scaleW, colors: 128, dither: "none", lossy: 70 },
    { fps: 10, w: scaleW, colors: 112, dither: "none", lossy: 90 },
    { fps: 10, w: scaleW, colors: 96, dither: "none", lossy: 110 },
    { fps: 10, w: scaleW, colors: 80, dither: "none", lossy: 140 },
    { fps: 10, w: 1120, colors: 80, dither: "none", lossy: 140 },
  ];
  const gifsicle = existsSync(join(HERE, "node_modules/.bin/gifsicle")) ? join(HERE, "node_modules/.bin/gifsicle") : null;
  const tmp = join(WORK, "tmp.gif");
  let bytes = 0, used = null;
  for (const t of tries) {
    execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", webm, "-t", String(dur), "-vf",
      `fps=${t.fps},scale=${t.w}:-2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=${t.colors}:stats_mode=diff[p];[s1][p]paletteuse=dither=${t.dither}:diff_mode=rectangle`,
      "-loop", "0", tmp]);
    if (gifsicle) execFileSync(gifsicle, ["-O3", ...(t.lossy ? [`--lossy=${t.lossy}`] : []), tmp, "-o", out], { stdio: ["ignore", "ignore", "ignore"] });
    else execFileSync("cp", [tmp, out]);
    bytes = statSync(out).size; used = t;
    if (bytes <= LIMIT) break;
    console.log(`  gif ${bytes} B too large (${JSON.stringify(t)}), retrying`);
  }
  // Poster (a representative late frame) and 3 review frames, taken from the GIF itself.
  const frameAt = (t, file) => execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-i", out, "-vf", `fps=${FPS},trim=start=${t.toFixed(2)}`, "-frames:v", "1", file]);
  frameAt(dur * 0.9, join(MEDIA, `${sc.id}.png`));
  [0.25, 0.55, 0.92].forEach((p, i) => frameAt(dur * p, join(FRAMES, `${sc.id}-${i + 1}.png`)));
  if (!keepVideo) rmSync(fdir, { recursive: true, force: true });
  const res = { id: sc.id, gif: out, bytes, seconds: Number(dur.toFixed(1)), ...used };
  console.log("  =>", JSON.stringify(res));
  return res;
}

/* ---------------------------------------------------------------- helpers used by scenes */
const fillText = (t, vars) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), t);

function recheckDay() {
  // The Thursday after today, in America/Sao_Paulo (strictly after, so it is always a future day).
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const d = new Date(`${ymd}T12:00:00Z`);
  const add = ((4 - d.getUTCDay() + 7) % 7) || 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}

/** A chat tool step: show the tool line, make the REAL call, show the real result. */
async function toolStep(S, scene, name, a, { dwell = 700 } = {}) {
  const id = await S.ev(([n, c]) => window.chat.tool(n, c), [name, compact(a)]);
  const t = Date.now();
  let result;
  try {
    result = await mcpCall(scene, name, a);
  } catch (e) {
    await S.ev(([i, m]) => window.chat.toolDone(i, m, false), [id, String(e.message).slice(0, 120)]);
    throw e;
  }
  const w = dwell - (Date.now() - t);
  if (w > 0) await sleep(w);
  await S.ev(([i, m]) => window.chat.toolDone(i, m), [id, summarize(name, result)]);
  return result;
}
const say = (S, text, ms) => S.ev(([t, m]) => window.chat.agent(t, m), [text, ms]);
const user = (S, text, ms) => S.ev(([t, m]) => window.chat.user(t, m), [text, ms]);
/** Outline an element in the app pane; does not throw when it is missing (logs it so the script can be fixed). */
const hl = async (S, target, ms = 1200) => {
  const ok = await S.ev(([t, m]) => window.ui.highlight(t, m), [target, ms]);
  if (!ok) console.log("  [warn] highlight target not found", JSON.stringify(target));
  return ok;
};
const go = (S, path, o) => S.ev(([p, op]) => window.ui.go(p, op), [path, o ?? {}]);
/** Move the visible cursor to a locator inside the app iframe, then click it for real. */
async function clickIn(S, css, { nth = 0, hasText } = {}) {
  const name = await S.ev(() => window.ui.front());
  const fr = S.page.frame({ name });
  let loc = fr.locator(css);
  if (hasText) loc = loc.filter({ hasText });
  loc = loc.nth(nth);
  await loc.scrollIntoViewIfNeeded();
  const bb = await loc.boundingBox();
  if (!bb) throw new Error(`clickIn: no box for ${css}`);
  await S.ev(([x, y]) => window.ui.cursorTo(x, y), [bb.x + Math.min(bb.width / 2, 60), bb.y + bb.height / 2]);
  await S.ev(() => window.ui.cursorClick());
  await loc.click({ position: { x: Math.min(bb.width / 2, 60), y: bb.height / 2 } });
}
const settle = (S) => S.ev(() => window.ui.settle());

/* ---------------------------------------------------------------- the scenes */
const SCENES = {
  "01-good-morning": async (sc, S) => {
    const t = sc.texts;
    await S.at(2);
    await user(S, t.user, 1700);
    await S.at(4);
    await toolStep(S, sc.id, "check_in", {}, { dwell: 1600 });
    await S.at(6);
    const reply = say(S, t.reply, 11000);
    (async () => { await S.at(8.2); await hl(S, { text: "BIRCH-3", within: "li", nth: 0 }); await S.at(12.2); await hl(S, { text: "SOLAR-3", within: "li", nth: 0 }); })();
    await reply;
    await S.at(17.5);
    await hl(S, { text: "BIRCH-4", within: "li.card" }, 1500);
    await hl(S, { text: "SOLAR-3", within: "li.card" }, 1500);
    await S.at(24);
  },

  "02-start-work": async (sc, S) => {
    const t = sc.texts;
    await S.at(0.3);
    await hl(S, { text: "BIRCH-3", within: "li.card" }, 1400);
    await S.at(2);
    await user(S, t.user, 3000);
    await S.at(5);
    await toolStep(S, sc.id, "search_cards", { project: "BIRCH", owner: "me" }, { dwell: 1500 });
    await S.at(7);
    await say(S, t.reply, 7000);
    await S.at(14);
    await user(S, t.yes, 500);
    await S.at(16);
    await toolStep(S, sc.id, "set_status", { ref: "BIRCH-3", status: "doing", done_when: "my review comments on the pricing page copy are back with Eva" }, { dwell: 700 });
    await S.at(17);
    await say(S, t.done, 1200);
    await S.at(19);
    await go(S, "/p/BIRCH");
    await hl(S, { text: "BIRCH-3", within: "li.card" }, 1800);
    await go(S, "/c/BIRCH-3");
    await hl(S, { css: ".log li", nth: 0 }, 1800);
    await S.at(24);
  },

  "03-log-progress": async (sc, S) => {
    const t = sc.texts;
    await S.at(2);
    await user(S, t.user, 4000);
    await S.at(6);
    await say(S, t.reply, 8000);
    await S.at(14);
    await user(S, t.yes, 500);
    await S.at(16);
    await toolStep(S, sc.id, "log_update", {
      ref: "SOLAR-3",
      text: "New landing serves on the preview with HTTPS; PR up for review. @bruno can you review it?",
      link: "https://github.com/solar-co/web/pull/321",
    }, { dwell: 700 });
    await S.at(17);
    await say(S, t.done, 1000);
    await S.at(18);
    await go(S, "/c/SOLAR-3");
    await hl(S, { css: ".log li", nth: 0 }, 1500);
    await hl(S, { css: 'a[href*="pull/321"]' }, 1500);
    await hl(S, { css: 'a[href="/u/bruno"]' }, 1500);
    await S.at(24);
  },

  "04-hand-off-and-wait": async (sc, S, ctxv) => {
    const t = sc.texts;
    const day = ctxv.recheckDay;
    await S.at(0.3);
    await hl(S, { text: "SOLAR-3", within: "li.card" }, 1500);
    await S.at(2);
    await user(S, t.user, 4800);
    await S.at(7);
    const found = await toolStep(S, sc.id, "search_cards", { query: "DNS", project: "SOLAR" }, { dwell: 1500 });
    if (found.structuredContent.total !== 0) throw new Error("expected no DNS card, got " + JSON.stringify(found.structuredContent.cards));
    await S.at(9);
    await say(S, fillText(t.reply, { RECHECK_DAY: day }), 11000);
    await S.at(20);
    await user(S, t.yes, 500);
    await S.at(22);
    const created = await toolStep(S, sc.id, "create_card", {
      project: "SOLAR", title: "Point example.com DNS", owner: "diego", status: "todo",
      done_when: "example.com resolves to the new landing", definition: "Origin: SOLAR-3",
    }, { dwell: 500 });
    const ref = created.structuredContent.ref ?? created.structuredContent.card?.ref;
    if (!/^SOLAR-\d+$/.test(ref ?? "")) throw new Error("create_card returned no ref: " + JSON.stringify(created.structuredContent).slice(0, 300));
    await toolStep(S, sc.id, "set_status", { ref: "SOLAR-3", status: "waiting", waiting_for: `Diego pointing the example.com DNS (${ref})`, recheck_on: day }, { dwell: 500 });
    await toolStep(S, sc.id, "log_update", { ref: "SOLAR-3", text: `Waiting on the DNS in ${ref}; @diego it's yours.` }, { dwell: 500 });
    await S.at(24.5);
    await say(S, fillText(t.done, { NEW_REF: ref }), 1500);
    await S.at(25.5);
    await go(S, "/p/SOLAR");
    await hl(S, { text: "SOLAR-3", within: "li.card" }, 1700);
    await hl(S, { text: ref, within: "li.card" }, 1700);
    await S.at(29.5);
    await S.ctx.addCookies(cookiesFor(ctxv.sessions.diego));
    await go(S, "/me", { fade: true, label: "Diego's view" });
    await hl(S, { text: ref, within: "li", nth: 0 }, 1500);
    await hl(S, { text: "SOLAR-3", within: "li", nth: 0 }, 1500);
    await S.at(34);
  },

  "05-close-with-evidence": async (sc, S) => {
    const t = sc.texts;
    await S.at(2);
    await user(S, t.user, 3800);
    await S.at(6);
    await say(S, t.reply, 10000);
    await S.at(16);
    await user(S, t.yes, 500);
    await S.at(18);
    await toolStep(S, sc.id, "set_status", { ref: "BIRCH-3", status: "done", evidence: "https://docs.google.com/document/d/pricing-copy-review", size: "small" }, { dwell: 600 });
    await toolStep(S, sc.id, "log_update", { ref: "BIRCH-3", text: "Review done, comments in the doc. @eva it's back with you." }, { dwell: 600 });
    await S.at(20.5);
    await say(S, t.done, 1500);
    await S.at(22);
    await go(S, "/feed?period=today");
    const ROW = "Review the pricing page copy";
    await hl(S, { text: ROW, within: "li.ev", nth: 0 }, 1400);
    await hl(S, { css: 'li.ev a[href*="docs.google.com"]' }, 1100);
    await hl(S, { css: 'li.ev a[href="/u/eva"]' }, 1100);
    // The activity bar has no Type menu any more (type= still filters through the URL): land on type=done for BIRCH.
    await go(S, "/feed?period=today&project=birch&type=done");
    await hl(S, { text: ROW, within: "li.ev", nth: 0 }, 1400);
    await sleep(1200);
  },

  "06-ui-tour": async (sc, S) => {
    await S.at(0.3);
    const scrollable = await S.ev(() => { const d = window.ui.front && document.querySelector("iframe.front").contentDocument; return d.scrollingElement.scrollHeight - d.scrollingElement.clientHeight; });
    console.log("  feed scrollable px:", scrollable);
    await S.ev((dy) => window.ui.scrollBy(dy, 3200), Math.min(scrollable, 1100));
    await S.ev((dy) => window.ui.scrollBy(-dy, 500), Math.min(scrollable, 1100));
    // search
    await clickIn(S, 'input[name="q"]');
    await S.page.keyboard.type("landing", { delay: 90 });
    await S.page.keyboard.press("Enter");
    await settle(S);
    await sleep(500);
    await hl(S, { text: "landing", within: "li.ev", nth: 0 }, 1200);
    await hl(S, { text: "landing", within: "li.ev", nth: 1 }, 1200);
    // clear search, Person facet -> Diego
    await clickIn(S, 'input[name="q"]');
    await S.page.keyboard.press("ControlOrMeta+a");
    await S.page.keyboard.press("Backspace");
    await S.page.keyboard.press("Enter");
    await settle(S);
    await sleep(400);
    await clickIn(S, "details.fmenu > summary", { hasText: "Person" });
    await sleep(400);
    await clickIn(S, 'a.fopt[href*="person=diego"]');
    await settle(S);
    await sleep(900);
    // project page SAGE
    await clickIn(S, 'a[href="/p/SAGE"]', { nth: 0 });
    await settle(S);
    await sleep(600);
    await hl(S, { text: "SAGE-4", within: "li.card" }, 1300);
    await clickIn(S, 'nav.tabs a', { hasText: "Done" });
    await settle(S);
    await sleep(900);
    await clickIn(S, 'nav.tabs a', { hasText: "Open" });
    await settle(S);
    await sleep(400);
    await clickIn(S, 'a[href="/c/SAGE-4"]');
    await settle(S);
    await sleep(2000);
    await clickIn(S, 'a[href="/team"]');
    await settle(S);
    await sleep(2800);
  },
};

/* ---------------------------------------------------------------- main */
async function main() {
  if (flag("reset")) { resetDb(); }
  setLocaleEn();
  const sessions = { ana: authCli("session", "ana"), diego: authCli("session", "diego") };
  TOKEN = authCli("token", "ana", "claude-code");
  await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } });
  await rpc("tools/list", {});

  browser = await chromium.launch();
  // Warm every page (Next dev compiles on first hit) for both sessions.
  const warmPaths = ["/me", "/feed", "/feed?type=done", "/feed?period=today", "/feed?period=today&type=done", "/feed?q=landing", "/feed?person=diego",
    "/p/SOLAR", "/p/BIRCH", "/p/SAGE", "/p/sage?tab=done", "/c/BIRCH-3", "/c/SOLAR-3", "/c/SAGE-4", "/u/diego", "/u/bruno", "/team"];
  for (const who of ["ana", "diego"]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addCookies(cookiesFor(sessions[who]));
    const p = await ctx.newPage();
    for (const path of warmPaths) { await p.goto(BASE + path, { waitUntil: "networkidle", timeout: 180000 }).catch((e) => console.log("warm failed", path, e.message)); }
    await ctx.close();
  }
  console.log("[warm] done");

  const results = [];
  const vars = { recheckDay: recheckDay(), sessions };
  for (const sc of story.scenes) {
    if (only && !only.some((o) => sc.id.startsWith(o.padStart(2, "0")))) continue;
    console.log(`[scene] ${sc.id}`);
    const S = await newScene(sc, sessions, { mode: sc.kind === "ui" ? "ui" : "agent" });
    try {
      await SCENES[sc.id](sc, S, vars);
    } catch (e) {
      console.error(`  scene ${sc.id} failed:`, e.message);
      await S.page.screenshot({ path: join(WORK, `fail-${sc.id}.png`) }).catch(() => {});
      await S.ctx.close().catch(() => {});
      throw e;
    }
    results.push(await finishScene(sc, S));
  }
  writeFileSync(join(WORK, "calls.json"), JSON.stringify({ recheckDay: vars.recheckDay, calls: callLog, results }, null, 2));
  await browser.close();
  if (flag("final-reset")) { resetDb(); }
  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
}
main().catch(async (e) => { console.error(e); try { await browser?.close(); } catch {} process.exit(1); });
