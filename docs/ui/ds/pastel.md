# Design system: Pastel

> 2026-11-11. A fourth proposal for the Feed-first direction, written after ralf's note on the first three: "gostei do neutro, mas prefiro algo mais notion/apple, com cores pasteis claras". It keeps what Neutro is and fixes what the judges found in all three (`docs/ui/ds/README.md`). Specimen: `docs/ui/ds/pastel.html` (light and dark token panels side by side, theme switch that also follows the system, org-accent switch, "Ver sem cor" grayscale check, the feed with its attention block at desktop and at 390px, the card page).

## TL;DR

- **Neutro, moved toward Notion and Apple.** Same ShadCN token names, same components, same cheap build. Warm off-white page (`#f8f7f4`), white objects, Notion's graphite text (`#37352f`), hairlines before shadows, 6/8/10px radii, one soft shadow for popovers only. Dark mode is Notion graphite (`#191919` / `#202020`), designed rather than inverted.
- **Pastel is a fill behind darker text of the same hue,** the Notion tag style: status chips, "Pedido novo", project tags, the wait callout. Nine Notion tag hues, each a fill plus a text color, every pair at 4.9:1 in both themes. Pastel never carries meaning alone; every chip has a word and every status has a shape.
- **Six statuses, six silhouettes:** broken ring, ring, triangle, solid square, check, slashed ring. Aguardando is the only solid mark, so it is the one that stands out, also in grayscale.
- **Alert ≠ destructive.** Alert is solid orange (the only solid chip, with a triangle and words) and is kept for an overdue wait. A stale card in the attention block shows the same triangle and words in `--alert-ink` without the fill, so the overdue wait is the heaviest thing on the screen; destructive is red text on a button. Different hue, different form.
- **Accessibility fixed where the earlier proposals failed:** field borders 3.1:1 or better on every surface, focus is a solid 2px outline with 2px offset, muted text 4.7:1 or better everywhere it sits. Every ratio below was computed from the values in this file.
- **System fonts, no download:** SF Pro on Apple devices is the Apple feel at zero cost.
- **`/feed` answers three questions in order: what needs me, how each project is going, what happened.** Attention block ("Pede atenção", only when it has items), filter bar (period, projects, people), project pulse (one line per active project), history. The history is in the past tense: an event shows what was true when it happened. Live state (overdue, days left, stale) appears only in the attention block, on the card page and on the board. No side rail.
- **The project leads every row.** Its icon (GitHub org avatar or site icon, a neutral monogram when there is none) in the left margin of every row, its name beside the mark when it changes. Project identity is icon and name, never a hue.
- **A row is a statement.** Line 1: project, card title, ref, then the outcome chip and the time in fixed right-hand columns. Line 2: who did what, `via client`. A third line only when there is something to read.
- **Icons come from Lucide** (`lucide-react`, already a dependency). The only hand-drawn shapes are the six status marks.

- **Three feed states that never look alike:** loading keeps the final geometry (real day header, still placeholder rows, "carregando…" where the count goes), error says what failed and offers "Tentar de novo", filtered empty says what the filter found and keeps the filter in the next action. A failed load is never an empty feed or a zero.

*Routine pass (2026-11-11): the feed was rebuilt around how people open it (`docs/ui/feed-routine.md`, F1 to F9): screen order, the project mark leading the row, compact rows with the outcome in a fixed column, the project pulse, the period control (Hoje, Ontem, Semana), the filter bar with multi-select toggles and an overflow list, and one text baseline per line. See "Event line", "Project mark", "Project pulse", "Period", "Filter bar", "Baselines" and `pastel-audit.md`, "Routine pass".*

*Visual pass (2026-11-11): links became chips derived from the URL (Lucide icon by kind, short label, quiet second part), people show their GitHub photo with initials as the fallback, rows without a status change got a type mark, a closed run says what it folds by kind, and the fixtures are real SOLAR data (people, projects, pull requests, runs). See "Link chip", "Person and avatar" and `pastel-audit.md`, "Visual pass (real data)".*

*Round 3 (2026-11-11): a name says what it does (filter toggle in the feed, link on the card page), one subtask line, the viewer's avatar in `--brand` on every nav, an error line that claims only what it knows, the follow toggle with one constant label, no semicolons in any visible string, and loading that lands in the loaded geometry (0px shift). See `pastel-audit.md`, "Round 3 fixes".*

*Round 2 (2026-11-11): landmarks and distinct region names, focus kept on every re-render, loading and error states, one active-filter signal, time at the top right on narrow containers, one vocabulary. See `pastel-audit.md`, "Round 2 fixes".*

*Round 1 (2026-11-11): the attention block replaced the right rail ("Esperas abertas", "Projetos hoje"); history and live state were split; accent presets changed to Azul / Petróleo / Oliva with a hue-distance rule; Lucide replaced the hand-drawn UI glyphs and text arrows. See `pastel-audit.md`, "Round 1 fixes".*

## Principles

1. **Pastel is a background, never the message.** A pastel fill always holds a word in the same hue. Remove the color ("Ver sem cor") and the word plus the mark still say everything.
2. **Shape first.** Each status mark has its own silhouette. Aguardando is the only filled shape.
3. **The accent means "you / here / selected".** Focus, current nav, your own avatar (in the nav of every screen and in every event line) and "você", selection (active filter), the follow toggle when on. Never a status, a category, a CTA or an alert, and its hue may not sit near one (see "Org accent").
7. **History is history.** An event in the feed or the card timeline says what was true when it happened, in the past tense, with absolute dates. "venceu", "em 2 dias", "parado" and the alert chip are live state: attention block, card page header, board only.
8. **Icons are library assets.** Lucide for every UI icon (arrows, chevron, check, plus, x, copy, alert, request, update, subtask, field, run, group, every link kind). Never a text arrow (`→ ← ↑ ↓`) in UI copy. The six status marks are the one hand-drawn set (accepted exception below).
4. **Hairlines and whitespace before boxes; one shadow level.** Lists sit on the page background. A bordered white card is only for something you can open (board tile, token box). Callouts (wait box, empty states) are flat pastel or muted fills with no border. The only shadow is `--shadow-pop` on popovers and toasts.
5. **Two text tones per surface:** `--foreground` and `--muted-foreground`. Hierarchy comes from size and weight.
6. **Mono only for identifiers:** card ref, commit sha and token. Time and client are set in the sans with tabular numbers, so the code font does not become a second voice on every row.

## Color tokens

Hex for fixed values (Notion's palette is hex, and Tailwind v4 accepts any color). OKLCH only where the org accent needs it.

| Token | Light | Dark | Role |
|---|---|---|---|
| `--background` | `#f8f7f4` | `#191919` | page (warm off-white / Notion graphite) |
| `--card` | `#ffffff` | `#202020` | objects you can open |
| `--popover` | `#ffffff` | `#252525` | menus, toasts (one step lighter in dark) |
| `--foreground` (+ `card-`, `popover-`, `secondary-`, `accent-foreground`) | `#37352f` | `#e1e0dc` | text 1 |
| `--muted-foreground` | `#6b6964` | `#a19f9b` | text 2 |
| `--muted` | `#f1f0ec` | `#262626` | quiet fills (empty state, token code) |
| `--secondary` · `--accent` | `#efeeea` | `#2c2c2c` | secondary button · hover surface (ShadCN `accent` is hover, not the brand) |
| `--primary` / `--primary-foreground` | `#37352f` / `#ffffff` | `#e1e0dc` / `#191919` | primary button in graphite ink |
| `--border` | `#e6e4df` | `#2f2f2f` | decorative hairline (dividers, card edges) |
| `--input` | `#8a8780` | `#74726e` | field and outline-button boundary (≥ 3:1) |
| `--ring` | `var(--brand)` | `var(--brand)` | focus outline |
| `--destructive` | `#b32a35` | `#ff8a8a` | delete, revoke, field error |
| `--alert` / `--alert-foreground` | `#ad5a0e` / `#ffffff` | `#e0904a` / `#191919` | solid alert chip, alert outline |
| `--alert-ink` | `#8f5013` | `#efb184` | alert text on the overdue wait box (card page only) |
| `--alert-wash` | `#fcf0e4` | `#2e241b` | overdue wait callout |
| `--wait-wash` | `#f6f2f9` | `#29232f` | wait callout (Notion purple block) |
| `--avatar-ring` | `rgb(55 53 47 / 0.18)` | `rgb(255 255 255 / 0.28)` | hairline drawn inside every photo's edge (decorative), so a light photo keeps an edge on the light page and a dark one on graphite |
| `--brand-h`, `--brand-c` | org config (default 265, 0.14) | same | the only org input |
| `--brand` | `oklch(0.50 c h)` | `oklch(0.76 c h)` | accent; lightness fixed by the system |
| `--brand-foreground` | `#ffffff` | `#191919` | text on `--brand` |
| `--brand-wash` | `oklch(0.955 c·0.25 h)` | `oklch(0.31 c·0.35 h)` | selection fill (active filter, current nav, follow toggle on) |
| `--shadow-pop` | `0 1px 2px #37352f0f, 0 6px 20px #37352f14` | `0 0 0 1px #2f2f2f, 0 10px 28px #00000080` | the one shadow |

### Tag pastels (fill / text)

Notion's select-tag colors in light, Notion's block colors in dark; the text color of each was solved per hue (same OKLCH hue as the fill) to reach 4.9:1 on its fill.

| Hue | Light fill / text | Dark fill / text | Used for |
|---|---|---|---|
| gray | `#e3e2e0` / `#615f5c` | `#373737` / `#a8a7a3` | Entrada, Descartado (struck through), project tag, avatars |
| brown | `#eee0da` / `#87523a` | `#4a3228` / `#ca9e8a` | reserved |
| orange | `#fadec9` / `#8f5013` | `#5c3b23` / `#e4aa7e` | reserved (alert family; not used for a status) |
| yellow | `#fdecc8` / `#885e00` | `#564328` / `#dab678` | Fazendo |
| green | `#dbeddb` / `#336f3e` | `#243d30` / `#7bb48e` | Feito |
| blue | `#d3e5ef` / `#08668e` | `#143a4e` / `#71adcf` | A fazer |
| purple | `#e8deee` / `#754e90` | `#3c2d49` / `#b496d0` | Aguardando |
| pink | `#f5e0e9` / `#93486e` | `#4e2c3c` / `#d195b0` | request mark (ink only; no pink chip) |
| red | `#ffe2dd` / `#a0483e` | `#522e2a` / `#de958b` | destructive hover fill only |

Status tokens are aliases, so a component asks for `--status-waiting` and `--status-waiting-bg`, never for a hue:

```css
--status-inbox: var(--tag-gray-foreground);     --status-inbox-bg: var(--tag-gray);
--status-todo: var(--tag-blue-foreground);      --status-todo-bg: var(--tag-blue);
--status-doing: var(--tag-yellow-foreground);   --status-doing-bg: var(--tag-yellow);
--status-waiting: var(--tag-purple-foreground); --status-waiting-bg: var(--tag-purple);
--status-done: var(--tag-green-foreground);     --status-done-bg: var(--tag-green);
--status-discarded: var(--tag-gray-foreground); --status-discarded-bg: var(--tag-gray);
--request: var(--tag-pink-foreground);          --request-bg: var(--tag-pink);
```

The status mark color is the same as the chip text (`--status-*`), so a mark passes 3:1 wherever its text passes 4.5:1.

### Org accent (whitelabel)

- The org sets `--brand-h` and `--brand-c`; the system fixes lightness (0.50 light, 0.76 dark) and derives `--brand-wash`. Contrast therefore does not depend on the brand.
- **The rule: the accent may not look like a status or the alert.** Hue distance is measured in OKLCH hue angle from each status ink, in both themes (the ink hue moves 1° to 7° between themes; the range below covers both).

| Ink | Light hue | Dark hue | Refused (closer than 20°, either theme) |
|---|---|---|---|
| Fazendo `status-doing` | 78.3° | 80.5° | 58° to 101° |
| Feito `status-done` | 147.8° | 154.7° | 128° to 175° |
| A fazer `status-todo` | 235.0° | 234.3° | 214° to 255° |
| Aguardando `status-waiting` | 310.2° | 307.8° | 288° to 330° |
| Pedido `request` | 350.1° | 350.6° | 330° to 11° |
| alert / destructive | 54.7° / 22.0° | 59.6° / 20.9° | 345° to 85° (band, as before) |

- **Allowed hue windows:** 101° to 127°, 175° to 214°, 255° to 287°. Everything else is refused. Chroma above 0.14 is refused too (at 0.16, hues 170° to 210° clip out of sRGB and drop under 4.5:1 on `--muted` in light).
- **Why a hue rule and not a color distance:** the system fixes the accent's lightness at the same lightness as the status inks (0.50 / 0.76 vs 0.48 to 0.51 / 0.72 to 0.79), so OKLab ΔE between accent and inks is small everywhere (0.003 to 0.083 at c 0.14) and hue is the only axis that separates them. The old Ameixa (h 320) was 9.8° from Aguardando (ΔE 0.037): "você" and the Aguardando ink read as one purple.
- **Sweep, computed:** every hue in the three windows in 1° steps, chroma 0.02 to 0.14: the lowest ratio of brand on background/card/muted/brand-wash, brand-foreground on brand, muted-foreground and foreground on brand-wash is **4.5 (light, brand on muted and on wash, h 191 c 0.14)** and **4.8 (dark, muted-foreground on wash, h 175 c 0.14)**.
- **Presets in the specimen** (sRGB from OKLCH, no clipping needed):

| Preset | h, c | Light / dark | Nearest status ink |
|---|---|---|---|
| Azul (default) | 265, 0.14 | `#3b5eb2` / `#85aeff` | A fazer, 30° |
| Petróleo | 195, 0.10 | `#007475` / `#57c5c5` | A fazer 39°, Feito 40° |
| Oliva | 114, 0.10 | `#63691a` / `#b0b86c` | Fazendo 33.5°, Feito 33.8° |

  Two refused examples sit beside them: Ameixa (320, next to an Aguardando chip) and orange (55, next to the alert chip).
- The layout writes `--brand-h/-c` from organization settings. Components never set a hue.

## Contrast

WCAG 2.x relative luminance, computed by a script from the hex values above (OKLCH accent values converted through OKLab to sRGB with clipping). Floored to one decimal, so 4.5 means at least 4.5.

**Lowest ratio per category**

| Category | Light | Dark | Requirement |
|---|---|---|---|
| Text (foreground, muted-foreground, destructive, alert-ink, button text on every surface it sits on) | 4.7 (`muted-foreground` on `accent`) | 5.1 (`destructive` on `tag-red` hover) | 4.5 |
| Text on pastel fills | 4.9 (all nine) | 4.9 (all nine) | 4.5 |
| Non-text (field border, status marks, alert, request mark, error icon) | 3.1 (`input` on `muted`) | 3.1 (`input` on `muted`) | 3.0 |
| Accent as text or focus ring (three presets) | 4.7 (`muted-foreground` on Azul wash) | 4.9 (`muted-foreground` on any of the three washes) | 4.5 |

**Text (needs 4.5)**

| Foreground | Background | Light | Dark |
|---|---|---|---|
| `foreground` | `background` · `card` · `popover` · `muted` · `accent` | 11.4 · 12.2 · 12.2 · 10.7 · 10.5 | 13.3 · 12.3 · 11.6 · 11.4 · 10.5 |
| `muted-foreground` | `background` · `card` · `popover` · `muted` · `accent` | 5.1 · 5.4 · 5.4 · 4.8 · 4.7 | 6.6 · 6.1 · 5.8 · 5.7 · 5.2 |
| `foreground` | `alert-wash` · `wait-wash` · `tag-gray` | 10.9 · 11.0 · 9.4 | 11.4 · 11.5 · 9.0 |
| `muted-foreground` | `alert-wash` · `wait-wash` | 4.8 · 4.9 | 5.7 · 5.7 |
| `foreground` · `muted-foreground` (error and empty callouts) | `muted` | 10.7 · 4.8 | 11.4 · 5.7 |
| `primary-foreground` | `primary` | 12.2 | 13.3 |
| `secondary-foreground` | `secondary` | 10.5 | 10.5 |
| `destructive` | `background` · `card` · `tag-red` (hover) | 5.9 · 6.3 · 5.2 | 7.7 · 7.1 · 5.1 |
| `alert-ink` | `background` · `card` · `alert-wash` | 5.8 · 6.3 · 5.6 | 9.4 · 8.7 · 8.1 |
| `alert-foreground` | `alert` (solid chip) | 4.9 | 6.9 |

**Text on pastel fills (needs 4.5)**

| Pair | Light | Dark |
|---|---|---|
| `tag-{gray, brown, orange, yellow, green, blue, purple, pink, red}-foreground` on its `tag-*` | 4.9 each | 4.9 each |

**Non-text (needs 3.0)**

| Foreground | on `background` (L / D) | on `card` (L / D) | on `muted` (L / D) | other |
|---|---|---|---|---|
| `input` (field boundary) | 3.3 / 3.6 | 3.5 / 3.3 | 3.1 / 3.1 | — |
| `status-inbox`, `status-discarded` | 5.9 / 7.3 | 6.3 / 6.7 | 5.5 / 6.2 | — |
| `status-todo` | 5.9 / 7.1 | 6.3 / 6.6 | 5.5 / 6.1 | — |
| `status-doing` | 5.3 / 9.1 | 5.7 / 8.4 | 5.0 / 7.8 | — |
| `status-waiting` | 6.0 / 6.8 | 6.4 / 6.3 | 5.6 / 5.9 | on `wait-wash` 5.8 / 5.9 |
| `status-done` | 5.6 / 7.3 | 6.0 / 6.7 | 5.2 / 6.3 | — |
| `request` | 5.7 / 7.2 | 6.1 / 6.7 | 5.4 / 6.2 | — |
| `alert` (mark, overdue outline) | 4.6 / 6.9 | 4.9 / 6.4 | 4.3 / 5.9 | on `alert-wash` 4.4 / 5.9 |
| `brand` as the follow-toggle border on `brand-wash` (three presets) | — | — | — | min 4.9 / 5.9 |
| `destructive` (error icon, Lucide `circle-alert`) | — | — | 5.5 / 6.6 | — |
| link chip icon (`muted-foreground` on `card`) · hover border (`input` on `card` / `background`) | — | 5.4 / 6.1 · 3.5 / 3.3 | — | hover border on background 3.3 / 3.6 |
| type marks `upd`, `subtask`, `field` (`muted-foreground`) | 5.1 / 6.6 | 5.4 / 6.1 | 4.8 / 5.7 | — |
| viewer ring (`brand`, 2px) on background · card · muted, three presets | min 5.2 / 7.9 | min 5.5 / 7.3 | min 4.9 / 6.8 | — |
| `avatar-ring` (decorative): photo edge against the page, without / with the ring | worst light photo 1.6 / 2.1 | worst dark photo 1.1 / 2.1 | — | not a control boundary; the name beside it identifies the person |
| skeleton bars (`border` on background, `secondary` on card) | 1.1 / 1.3 | 1.1 / 1.1 | — | decorative; the words "carregando…" (`muted-foreground`, 5.1 / 6.6) carry the state |

**Accent presets (as text "você", as focus ring, as fill with text)**

| Preset | brand on background · card · muted · brand-wash (L) | (D) | brand-foreground on brand (L / D) | muted-foreground on brand-wash (L / D) | foreground on brand-wash (L / D) |
|---|---|---|---|---|---|
| Azul (265, 0.14) | 5.7 · 6.1 · 5.3 · 5.3 | 7.9 · 7.3 · 6.8 · 5.9 | 6.1 / 7.9 | 4.7 / 4.9 | 10.6 / 9.9 |
| Petróleo (195, 0.10) | 5.2 · 5.5 · 4.8 · 4.9 | 8.5 · 7.9 · 7.3 · 6.2 | 5.5 / 8.5 | 4.8 / 4.9 | 10.8 / 9.8 |
| Oliva (114, 0.10) | 5.4 · 5.8 · 5.1 · 5.1 | 8.3 · 7.7 · 7.1 · 6.1 | 5.8 / 8.3 | 4.8 / 4.9 | 10.8 / 9.8 |

Brand on brand-wash is also the text of the follow toggle when on (4.9 light minimum, Petróleo). The origin chip of a from/to pair is `muted-foreground` with no fill: 5.1 / 6.6 on `background`, 5.4 / 6.1 on `card`.

`--border` (1.1–1.2:1 light, 1.1–1.3:1 dark against background, card, muted) is decorative: it separates list rows and outlines cards, never a control. Every control boundary uses `--input`.

### CSS (adoption is this block plus the `@theme inline` additions)

```css
:root {
  color-scheme: light dark;
  --background: #f8f7f4; --foreground: #37352f;
  --card: #ffffff; --card-foreground: #37352f; --popover: #ffffff; --popover-foreground: #37352f;
  --primary: #37352f; --primary-foreground: #ffffff;
  --secondary: #efeeea; --secondary-foreground: #37352f;
  --muted: #f1f0ec; --muted-foreground: #6b6964;
  --accent: #efeeea; --accent-foreground: #37352f;
  --destructive: #b32a35; --border: #e6e4df; --input: #8a8780;
  --radius: 0.625rem; /* unchanged: lg 10px, md 8px, sm 6px */
  --tag-gray: #e3e2e0;   --tag-gray-foreground: #615f5c;
  --tag-brown: #eee0da;  --tag-brown-foreground: #87523a;
  --tag-orange: #fadec9; --tag-orange-foreground: #8f5013;
  --tag-yellow: #fdecc8; --tag-yellow-foreground: #885e00;
  --tag-green: #dbeddb;  --tag-green-foreground: #336f3e;
  --tag-blue: #d3e5ef;   --tag-blue-foreground: #08668e;
  --tag-purple: #e8deee; --tag-purple-foreground: #754e90;
  --tag-pink: #f5e0e9;   --tag-pink-foreground: #93486e;
  --tag-red: #ffe2dd;    --tag-red-foreground: #a0483e;
  --alert: #ad5a0e; --alert-foreground: #ffffff; --alert-ink: #8f5013; --alert-wash: #fcf0e4;
  --wait-wash: #f6f2f9;
  --brand-h: 265; --brand-c: 0.14; /* per organization, written by the layout */
  --brand: oklch(0.5 var(--brand-c) var(--brand-h)); --brand-foreground: #ffffff;
  --brand-wash: oklch(0.955 calc(var(--brand-c) * 0.25) var(--brand-h));
  --ring: var(--brand);
  --shadow-pop: 0 1px 2px rgb(55 53 47 / 0.06), 0 6px 20px rgb(55 53 47 / 0.08);
  /* + the --status-* / --request aliases listed above */
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: #191919; --foreground: #e1e0dc;
    --card: #202020; --card-foreground: #e1e0dc; --popover: #252525; --popover-foreground: #e1e0dc;
    --primary: #e1e0dc; --primary-foreground: #191919;
    --secondary: #2c2c2c; --secondary-foreground: #e1e0dc;
    --muted: #262626; --muted-foreground: #a19f9b;
    --accent: #2c2c2c; --accent-foreground: #e1e0dc;
    --destructive: #ff8a8a; --border: #2f2f2f; --input: #74726e;
    --tag-gray: #373737;   --tag-gray-foreground: #a8a7a3;
    --tag-brown: #4a3228;  --tag-brown-foreground: #ca9e8a;
    --tag-orange: #5c3b23; --tag-orange-foreground: #e4aa7e;
    --tag-yellow: #564328; --tag-yellow-foreground: #dab678;
    --tag-green: #243d30;  --tag-green-foreground: #7bb48e;
    --tag-blue: #143a4e;   --tag-blue-foreground: #71adcf;
    --tag-purple: #3c2d49; --tag-purple-foreground: #b496d0;
    --tag-pink: #4e2c3c;   --tag-pink-foreground: #d195b0;
    --tag-red: #522e2a;    --tag-red-foreground: #de958b;
    --alert: #e0904a; --alert-foreground: #191919; --alert-ink: #efb184; --alert-wash: #2e241b;
    --wait-wash: #29232f;
    --brand: oklch(0.76 var(--brand-c) var(--brand-h)); --brand-foreground: #191919;
    --brand-wash: oklch(0.31 calc(var(--brand-c) * 0.35) var(--brand-h));
    --shadow-pop: 0 0 0 1px #2f2f2f, 0 10px 28px rgb(0 0 0 / 0.5);
  }
}
@layer base {
  * { @apply border-border; }               /* drop outline-ring/50 */
  :focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
}
```

### Mapping onto `src/app/globals.css`

- **Changed values, same names:** `background`, `foreground`, `card(-foreground)`, `popover(-foreground)`, `primary(-foreground)`, `secondary(-foreground)`, `muted(-foreground)`, `accent(-foreground)`, `destructive`, `border`, `input`, `ring` (now `var(--brand)`). `--radius` stays `0.625rem`. Dark `--border`/`--input` become opaque hex (they are alpha today).
- **Unchanged:** `chart-*`, `sidebar-*` (no chart or sidebar in v0; set `--sidebar-ring: var(--ring)` when one appears).
- **New (register as `--color-*` in `@theme inline`):** `avatar-ring`, `tag-{9 hues}` and `tag-{9 hues}-foreground` (18), `status-{6}` and `status-{6}-bg` (12 aliases), `request`, `request-bg`, `alert`, `alert-foreground`, `alert-ink`, `alert-wash`, `wait-wash`, `brand`, `brand-foreground`, `brand-wash`. Inputs only: `brand-h`, `brand-c`. Utility: `shadow-pop` (as `--shadow-pop` in `@theme`).
- **Removed behavior:** `outline-ring/50` in the base layer and `focus-visible:ring-ring/50` in `src/components/ui/{button,input,select,badge}.tsx`, replaced by the solid outline.

## Type, space, shape, motion

**Families.** UI: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. Mono: `ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace`. Why: the Apple feel ralf asked for is SF Pro itself, which only the system stack delivers (it cannot be served as a web font); it costs zero bytes and no layout shift; Notion uses the same approach. Windows and Android get Segoe UI and Roboto, which are calm and cover PT-BR diacritics. Inter is listed only to catch machines that have it installed; nothing is downloaded. This drops Geist from `layout.tsx` (`next/font`), so `--font-sans`/`--font-mono` in `@theme inline` point at the stacks above.

| Role | Size / line | Weight | Tracking |
|---|---|---|---|
| Card title (`/c`) | 28 / 34 | 700 | −0.022em |
| Page title | 26 / 32 | 700 | −0.02em |
| Day header | 16 / 22 (date 14, 400, muted) | 700 | −0.01em |
| Card title in an event line | 15 / 22 | 600 | −0.005em |
| Project name in a row (wide), pulse name | 13 / 22, 13 / 20 | 600 | 0 |
| Project kicker above the title (narrow) | 12 / 16 | 600, muted | 0 |
| Body (phone 15 / 22) | 14 / 20 | 400 | 0 |
| Meta: person, verb, client | 13 / 18 | 500 name, 400 rest | 0 |
| Label (sentence case, no caps) | 12 / 16 | 500 | 0 |
| Mono: ref, token | 12 / 18 | 400 | 0, tabular |
| Time, client (sans) | 12 / 22 | 400 | 0, tabular |

- **Hierarchy in the event line:** card title 15/600 in `--foreground` outranks the person (13/500); verb and client are 13/400 muted.
- **Spacing:** 4px base: 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 44, 56. Event line padding 10 (phone) / 12; between day groups 24; sections 44.
- **Radius:** 10px cards, frames, callouts (`--radius`); 8px buttons and fields (`radius-md`); 6px chips (`radius-sm`); 4px the alert chip, on purpose; pills (follow, filter chip) full.
- **Borders and elevation:** 1px `--border` hairlines; `--input` on fields and outline buttons. One shadow: `--shadow-pop`, popovers and toasts only. No gradients, no blur.
- **Motion:** 120ms ease-out on color, background and border (the name button's hover fill included); 180ms ease-out on run expand (`grid-template-rows` from `0fr` to `1fr`); 180ms on the chevron rotation. Nothing at 300ms or more. Off under `prefers-reduced-motion`. Loading placeholders are still: no shimmer, no pulse.
- **Focus:** `outline: 2px solid var(--ring); outline-offset: 2px` on every interactive element, including the card title link and fields (the field border stays `--input` underneath).
- **Focus management (the reader keeps their place).** Nothing that re-renders may leave focus on `body` or move the page under the reader:
  - Period, project and person toggles in the bar change in place (the bar never re-renders) and keep focus; the pulse and the history below them re-render.
  - "Limpar filtros" (bar or empty state) moves focus to "Todos" in the Projetos group, which keeps its place.
  - "Ver a semana" (filtered-empty state) moves focus to what took the empty state's place (the first day heading, `h2 tabindex="-1"`, or the empty heading again) and scrolls by the pulse's growth, so that heading sits where the empty heading was (measured within 2px).
  - A project mark or a name in the history toggles that project or person; focus lands on the same control in the re-rendered list (same attribute, same index), held at the same height on screen. When that control left the list (the person or project was switched off), focus goes to the control nearest to where it was. A name or mark in the attention block keeps focus (the block does not re-render).
  - A pulse line toggles its project; the pulse re-renders with the same geometry (it ignores the Projetos filter) and focus returns to the same line.
  - "+N" opens its list and focuses the search field; Escape or a second press closes it, the picks move inline, and focus returns to "+N" (or to the last pick when nothing is left behind "+N").
  - "Tentar de novo" moves focus to the first heading of the column ("Pede atenção", or the first day when the queue is empty), which sits at the same place in loading and loaded.
  - Toggles (run, attention, follow, theme, accent, "Ver sem cor") change in place and keep focus.
  - A name on the card page is a link to `/feed?pessoa=X`: the one action meant to leave the place; in the specimen it filters the desktop feed by that person and focuses that person's toggle in the bar, scrolled into view.

## Recurring elements

- **Status marks** (14px SVG, `currentColor` = `--status-*`), hand-authored. They live inside chips and before each count in the project pulse; the feed's margin now belongs to the project mark: Entrada broken ring; A fazer ring; Fazendo outlined triangle (play); **Aguardando solid rounded square with knocked-out pause bars, the only filled mark**; Feito bold check; Descartado ring with a slash that crosses its edge.
- **Icons** (Lucide, `lucide-react`; the specimen inlines the same path data and names each icon in a comment): `inbox` for a request (pink, `--request`, in the "Pedido" chip and the pulse), `message-square-text` for a project whose only activity in the period is updates (pulse), the link kinds in "Link chip" below, `search` (overflow list), `triangle-alert`, `chevron-down`, `check`, `plus`, `x` ("Limpar filtros"), `copy`, `arrow-left` (back to the feed). The type marks of the old gutter (`list-checks`, `pencil`, `ellipsis-vertical`, `text-align-start`) and the from/to `arrow-right` left the specimen with the gutter and the pair (see "What left the row").
- **Status chip.** `--status-*-bg` fill, mark and label in `--status-*`, 22px, 6px radius, 12.5/500 (Aguardando 600). Descartado label struck through. Labels from `STATUS_LABELS`.
- **Outcome chip.** The status a card got (status chip), "Pedido" for a request (`--request-bg` fill, `--request` ink, Lucide `inbox`), or, on a closed run, the done count ("2 feitos" in the Feito chip). One chip per row. The origin status and the word "em" are gone (see "What left the row").
- **Alert chip.** The only solid chip: `--alert` fill, `--alert-foreground` text, 4px radius, `triangle-alert` + words ("espera venceu ontem", "parado há N dias úteis"). Live state only: attention block, overdue wait box on the card page, board tile. Never in a history line.
- **Destructive.** Never a chip. Outline button with `--destructive` text; hover fills `--tag-red` with a `--destructive` border. Field errors: `--destructive` border and help text.
- **Event line (row anatomy).** Wide container (560px and up), one grid: `[project mark 24 | project name 72 | card title + ref | outcome 100 | time 36]`, 8px gaps. Line 1 items share one baseline (`align-items: baseline`); the mark aligns to the top of the row. The outcome chip is left-aligned in its fixed column, so the eye runs down one column of outcomes; rows with no outcome (update, subtask, field change) leave it empty. Line 2 (meta) spans title to time: avatar + name, the verb phrase, `via client` bound to the last word. Payload lines only when there is something to read. Narrow container (phone, cells): `[mark 24 | content | time]`; the outcome chip is the first item of the meta line and a changed project prints its name as a 12px kicker above the title (the mark moves down to the title line). The time sits in its own grid column at every width (it used to float on narrow containers, which could not share the title's baseline).
  - Per kind, as words someone could say aloud (outcome chip in brackets):
    - status change to waiting: `[Aguardando]` "xvito pôs em espera via claude-code", then "Esperando assinaturas do Safe de lock (3 de 6), olhar de novo em sex, 13 nov" as one sentence on a `--wait-wash` inline fill.
    - started: `[Fazendo]` "Carla começou via claude-ai", then "Pronto quando: …".
    - update with text and link: no chip, "Gabe registrou uma atualização via cursor", the text, the link chip alone on its line.
    - done with evidence: `[Feito]` "xvito concluiu via claude-code", the evidence chip alone under it (its accessible name starts with "Evidência").
    - quick record (card created already done): `[Feito]` "Carla registrou como feito via claude-ai", the evidence chip.
    - discard: `[Descartado]` "Rodrigo Fontes descartou via claude-ai", "Motivo: …".
    - request for someone: `[Pedido]` "xvito pediu para [Rodrigo Fontes] via claude-code". For the viewer: "Bruno pediu para você via chatgpt".
    - card created for oneself: the status it got (`[A fazer]`), "Gabe criou o card via cursor".
    - subtask: no chip, "Carla concluiu a subtarefa Deixar o modal rolar com o celular deitado via claude-ai".
    - field change: no chip, "ralf mudou o prazo para sex, 20 nov via claude-code" (the value is one unbreakable unit).
  - On the card page the same row drops the project and the title (one card) and brings size back as a payload line ("Tamanho: médio").
  - No row hover: only the title, the mark and the name react.
- **What left the row, and why.** The status mark in the gutter (the outcome chip carries the same shape and word, so "Ver sem cor" still reads; the gutter now says the project). The type marks for update, subtask and field (the verb says the kind; an empty outcome column says "no outcome"). The from/to pair and "mudou o status" (one chip in a fixed column is scannable; a pair is not, and the verb names the move: "pôs em espera", "começou", "concluiu"). The word "em" before a status chip. Size (it matters for the weekly minutes and stays on the card page). The visible "Evidência" label (the chip stands alone as the proof; the label is still the start of its accessible name).
- **Project mark.** The project's icon in a rounded square (5px radius at 20px, so it never reads as a person, who is round), 20px in rows, the pulse and the attention block, 16px in pills and the card trail, 28px available. `--card` behind the image (transparent icons sit on the surface), `--avatar-ring` hairline inside the edge (the same image hairline people have), so a white icon (Kite) holds on the light page and a black one (Sage, Grove) on graphite. No icon: the first letter, 11/700, `--tag-gray-foreground` on `--tag-gray` (4.9:1), the system's neutral "no color" fill, no ring. In a row the mark is a 24px toggle button ("Filtrar por projeto BIRCH", `aria-pressed`) that adds or removes the project in the Projetos filter of its frame; hover fills `--accent`. The project name prints beside the mark (wide) or as a kicker above the title (narrow) only when it differs from the row above, so five BIRCH rows say "BIRCH" once and show the mark five times; the visible name is `aria-hidden` because the mark's button name already says the project on every row. Icons are stored at 40px (2x); the specimen inlines them (about 15 KB of base64).
- **Link chip.** The app stores only the URL, so everything on the chip is derived from it. A chip is a real link: Lucide icon by kind (`--muted-foreground`, 13px), a short label (`--foreground`, 12.5/500) and, where it helps, a quiet second part (`--muted-foreground`, 400; a commit sha in mono). `--card` fill with a `--border` hairline and 6px radius, 24px tall (touch minimum). It never reads as a status tag (no pastel fill, an icon of a link kind) nor as the size chip (no fill, no icon). It is one atomic inline box: it wraps to the next line as a unit and only when it alone is wider than the line does its text wrap inside it, so it never overflows at 390. Hover changes the border to `--input` and the icon to `--foreground`, nothing else, 120ms; focus is the usual 2px `--ring` outline. The full URL is the `title` and the end of the accessible name: `"Pull request portal #316, github.com/solar-co/web/pull/316"`. **Proof, one rule:** when the link proves the card done (done, quick record) the chip stands alone under the meta line and its accessible name starts with "Evidência" ("Evidência: Pull request portal #316, …"). No visible label: "Evidência [chip]" next to other chips read as parts, not as a statement (F9). "Link" as a label is gone: the icon already says the kind.

  | URL | Icon (Lucide) | Label | Second part | Name starts with |
  |---|---|---|---|---|
  | `github.com/o/r/pull/N` | `git-pull-request` | `r #N` | | Pull request |
  | `github.com/o/r/pull/N/files…` | `file-diff` | `r #N` | arquivos | Pull request |
  | `github.com/o/r/issues/N` | `circle-dot` | `r #N` | | Issue |
  | `github.com/o/r/actions/runs/ID` | `workflow` | `r` | run ID | Execução do GitHub Actions |
  | `github.com/o/r/commit/SHA` | `git-commit-horizontal` | `r` | first 7 of SHA, mono | Commit |
  | `github.com/o/r/blob/…/file` | `file-code` | `r` | file name | Arquivo |
  | `github.com/o/r` (anything else) | `globe` | `o/r` | | Repositório |
  | `docs.google.com/spreadsheets/…` | `sheet` | Planilha do Google | | (label) |
  | `docs.google.com/document/…`, `/presentation/…` | `file-text` | Documento / Apresentação do Google | | (label) |
  | `drive.google.com/drive/folders/…` | `folder` | Pasta no Drive | | (label) |
  | `figma.com/design/KEY/Name…` | `pen-tool` | Name, dashes to spaces | Figma | Arquivo |
  | YouTube, Vimeo, Loom | `circle-play` | Vídeo no YouTube | | (label) |
  | Instagram, X, Warpcast, TikTok | `image` | Reel / Post no Instagram | | (label) |
  | a URL ending in an image extension | `image` | file name, cleaned | host | Imagem |
  | any other site | `globe` | host without `www.` | path, when 28 characters or less | Site |

  No brand logos: this Lucide version has none, and a generic icon by kind is what the reader needs (code, a run, a sheet, a design, a video). The label of a GitHub link is the repo name, which doubles as a second project cue next to the ref.
- **Link chip, enriched (Option, not in the app).** What a chip could show after the server looks the link up on GitHub: PR state as icon shape plus word (`git-merge` Mesclado, `git-pull-request` Aberto, `git-pull-request-draft` Rascunho, `git-pull-request-closed` Fechado, never color, since every hue is a status), repo and number, `+259 −20`, and the PR title. Drawn only in the elements section, with real numbers. Cost: a GitHub App or token per organization with read access to private repos (portal is private), a fetch on write plus a refresh when the PR changes (a webhook or a poll), a cache table for link metadata, rate limits (5000 requests per hour per token), and a stale-state rule for when GitHub is down. The screens use only the URL-derived chip. If one field is worth it, it is the state on an "Evidência" chip (an open PR as proof of "Feito" is a different claim from a merged one); that is a pending owner decision, see `pastel-audit.md`.
- **History vs live.** A history line (feed, card timeline) is written in the past tense and shows the wait as recorded, as one sentence: what is awaited and the absolute look-again date. No "venceu", no "em 2 dias", no alert chip, no "parado". On the card page the timeline also skips a value the header shows as current (the open wait, "Pronto quando").
- **New request** (a `created` event whose owner is not the actor). One treatment: the "Pedido" outcome chip (pink fill, `inbox`); meta "xvito pediu para [Rodrigo Fontes]" (or "você" in `--brand`); "pediu para" is the one verb for a request, in the history and in the attention block. The status the card was created in is not repeated in the row. No row wash. The request addressed to the viewer is surfaced in the attention block, not by restyling the history line.
- **Attention block ("Pede atenção").** Top of `/feed`, at every width, rendered only when it has items. Scope: the viewer's queue (cards the viewer owns or follows; requests to the viewer). Order: overdue waits, then requests to the viewer, then stale cards (Fazendo with no event for 3+ working days), within a kind the viewer's own rows first, then oldest first. Cap: up to 4 items all show (hiding one row would save less than the toggle and its gap cost); from 5 on, 3 rows show and a ghost "Mostrar os N" button (`aria-expanded`) opens the rest, "Recolher" closes. "Mostrar os N" / "Recolher" is the one expand/collapse pair in the product (runs use it too). Each instance is a region named by its heading plus a visually hidden suffix, so three blocks on one page stay distinct in a landmark list. Row: project mark (a toggle, like in the history), title + ref (a link), then one meta line: alert chip + what is awaited + "dono [person]" for a wait or a stale card; "[person] pediu para você hoje às 10:15" for a request (no separator: the words read as one sentence). White card with hairline rows (it is a list of things you open). It does not follow the history filters, which sit below it and scope only the history.
- **Collapsed run.** Same person, same client, **same project**, all within 60 minutes of the run's first event, 3 or more in a row, and only events without text of their own: quick records (`create_card` with `done`), `subtask_done`, `field_changed`. An `update` (`log_update` always has text) is never collapsed and breaks the run. The project condition is new: with the project leading the row, a run has one mark and one name. Line 1 is a sentence in the title slot: "[V2] concluiu 2 subtarefas e registrou 2 cards como feitos via claude-ai" (kinds: "concluiu N subtarefas", "registrou N cards como feitos", "alterou N campos"; the last word travels with `via`); the outcome column shows how many ended done ("2 feitos" in the Feito chip) and the time column the latest time. Then a ghost "Mostrar os 4" / "Recolher" (`aria-expanded`). Closed, the body is `inert`, 0 rows tall and `visibility: hidden` (the hide waits for the 180ms collapse). Open, nested rows keep title (once per card), verb, payload, outcome and time in the same right-hand columns as the rows outside, and the run line hides its own time (the first nested row carries it). "Mostrar os N" / "Recolher" changes its label with `aria-expanded` on purpose (a disclosure).
- **Grouped card.** 2+ consecutive events on one card (after runs are taken): mark, name, card title once; then "[Gabe] fez 2 registros seguidos via cursor" when one person through one client made them all (nested rows carry verb, payload, outcome and time), or "2 registros seguidos neste card" when not (nested rows keep person and client). The group line prints its latest time in the time column and its first nested row hides the same time (space kept), at every width. Nested rows line up their outcome and time columns with the rows outside (the nested list ends at the same right edge; the columns have fixed widths).
- **Day header.** Sticky; "Hoje" / "Ontem" / "Segunda" 16/700 + "quarta-feira, 11 de novembro" muted; right side "12 registros" from the visible (filtered) events. Zero events: "Sem registros". Loading: the same header with "carregando…" in place of the count (the date is known without data, the count is not). Never names, never per-person counts.
- **Wait box** (Notion callout), card page only. `--wait-wash`, no border, 10px radius, a `dl`: O quê / Olhar em. No header: the status chip next to it already says "Aguardando". In the history the wait is a sentence, not a box (see "Event line"). On the card page: the date plus "em 2 dias"; overdue: `--alert-wash`, 1px `--alert` outline, date in `--alert-ink` 600 and the alert chip "venceu ontem" after it. Max 520px; full width on phone.
- **Board tile.** White card, hairline border: mark + ref + alert chip (right), title 600, last event (avatar, name, via client, when). Hover: `--input` border. No drag, no edit.
- **Filter bar.** One bar between the attention block and the pulse, scoping the pulse and the history (never the attention block): Período, Projetos, Pessoas, each a labelled group (`role="group"`, `aria-labelledby` its visible label) of toggle buttons with `aria-pressed`. Labels sit in a fixed 68px column on wide containers, so the first toggle of every group starts at the same x; below 560px each label takes its own line and "Período" is visually hidden (Hoje, Ontem, Semana say what they are; the group keeps the name). Gaps: 6px inside a group, 12px between groups.
  - **Projetos**: pills, 28px tall, 16px mark + name, `--card` fill with a `--border` hairline, hover `--input` hairline. **Pessoas**: the photo at 24px in a 28px round button; the name is the accessible name ("Gabe", "ralf (você)") and a tooltip (`--popover`, `--shadow-pop`) on hover and keyboard focus, placed beside the photo so it covers only other photos, never text, flipping to the left near the frame's edge. The viewer's "você" ring is left out here: in this bar a ring means selected.
  - **Selected**: 2px `--brand` inset ring + `--brand-wash` (pills), 2px `--brand` ring outside a 2px page-colored gap (photos). This is the only visual sign of an active filter: row marks, names and pulse lines report it through `aria-pressed` only (a fill on every matching row would light the whole list and say the filter twice).
  - **All**: nothing picked means all, and "Todos" / "Todas" is pressed then; pressing it clears that group. **One-step clear**: "Limpar filtros" (ghost, Lucide `x`) on the period row clears projects and people; it keeps its place and is `visibility: hidden` (out of the tab order) when there is nothing to clear.
  - **Overflow** (more than 8 items in a group): the first 7 stay inline (the picked ones always inline), the rest go behind "+N" (`aria-expanded`). It opens a panel in the flow under the toggles (it pushes what is below and covers nothing): a search field ("Buscar projeto") and a checklist of every item with its mark; Escape or a second press closes it, picks move inline and focus returns to "+N". The specimen shows it with the 9 projects the SOLAR portal lists.
  - Clicking a project mark or a person's name in a row, or a pulse line, toggles the same filter. On phone the bar wraps and never scrolls sideways.
- **Project pulse.** Between the filter bar and the history, a list headed "Projetos hoje" / "Projetos ontem" / "Projetos na semana" (a region whose name carries the frame, like the attention block). One line per project with activity in the period, ordered by its most recent event: mark, name (13/600), the outcomes in words, each after its status mark ("✓ 2 feitos  ❚❚ 1 aguardando  ▷ 2 em andamento  ✉ 1 pedido  ⊘ 1 descartado", in that order; "N novos" for cards created for oneself), and the photos of who acted (18px, overlapping, up to 4, then "+N"). A project with only updates says "N atualizações". Counts are cards by their latest outcome in the period, from the same events as the history, under the period and Pessoas filters; the Projetos filter does not hide lines (the pulse is also the project switcher), so for every picked project the line equals what the history shows (checked: 40 lines, 0 mismatches). Each line is a toggle button for its project (`aria-pressed`, no visual pressed state, see Filter bar); hover fills `--accent`. Lines are 26px; on wide containers the name sits in the same 72px column as the history's project names. Never a per-person number. While loading, the heading is real and each line of the last loaded pulse is a still bar of the same height.
- **Period.** A segmented control in the bar: Hoje, Ontem, Semana (Monday to today). It replaces "Mostrar dias anteriores": "Semana" shows every day of the week, so loading older days on demand no longer has a job, and one control is simpler than two. "Semana" is the same screen: the pulse over the week and the history grouped by day, each day folded by the same run and group rules. The filtered-empty state outside "Semana" offers "Ver a semana" (filters kept).
- **Baselines.** In every inline run (meta line, chip row, pulse line, attention row, filter bar, nav, card facts) every text sits on one baseline, at rest, on hover and on focus. Rules: an inline-flex box (chip, alert chip, name button, link chip, pulse count) takes its baseline from its text span (`align-self: baseline`, line-height equal to the box), never from its icon (an svg's baseline is its bottom edge, which is what put the names 1.6px below their verbs); grids that hold texts of different sizes on one line align by baseline; hover changes only fills and borders. A script checks it: every visible text in the three screens is probed for its first-line baseline and compared with its neighbors on the same line, then every control is hovered and focused (see `pastel-audit.md`, "Routine pass").
- **Buttons.** Primary graphite ink, secondary, outline (`--input` border), ghost, destructive (outline + red text). 32px (28 small). Never brand-filled.
- **Person and avatar.** The person's GitHub photo, round, 20px in lines (26px in the nav), with a `--avatar-ring` hairline inside its edge. The viewer's photo carries a 2px `--brand` ring outside it (20 + 2 + 2 = the 24px of the name button), and "você" after the name; without a photo the viewer's initials sit on a `--brand` fill. No photo, or a photo that fails to load: two initials on `--tag-gray` (the failed image is replaced by them, `data-ini`). The name is the GitHub display name (`ralfdev` shows as "ralf", `skyler` as "xvito"); the login stays in the URL (`/feed?pessoa=skyler`). Shared accounts (`solar-cocrew`, "Solar Agency") are not people: nobody talks to an agent as them or confirms a write as them, so they never appear as an actor, in the Pessoa filter or as a follower; their pull requests still appear as evidence links. Photos are fetched once and stored at 48px (about 2 KB each); the specimen inlines them.
- **Person name.** Avatar + name, 24px tall (the touch minimum even inside an 18px meta line). One behaviour per screen, and the control says which:
  - **Feed (history and attention block): a filter toggle.** `<button aria-label="Filtrar por xvito" aria-pressed>`; `aria-pressed` is true on every name of a person in the Pessoas filter, and pressing such a name removes that person (the filter is multi-select). Hover fills `--accent` like a ghost button (a control, not a profile link). No visual pressed fill: the pressed toggle in the bar is the one visible sign of the filter, and a fill on every name of a filtered list would light the whole list (catalog 22) and say the filter twice.
  - **Card page (facts, timeline, followers): a link.** `<a href="/feed?pessoa=xvito" aria-label="Registros de xvito no feed">`; it opens in a new tab like any link. Hover underlines the name.
- **Follow toggle.** Pill with one constant label, "Seguir"; `aria-pressed` carries the state (the APG toggle pattern: a label that also changed would announce the state twice). Off: `--card`, `--input` border, `plus` + "Seguir". On: `--brand-wash` fill, `--brand` border and text, `check` + "Seguir". Only the icon swaps, at the same size, so nothing moves (measured 0px). Hover changes the border to `--foreground` and nothing else. It sits on the crumb row, so it never wraps alone at 390px and it weighs less than the wait box.
- **Card page header.** Crumb row: `arrow-left` "Feed" / "Grove" on the left, follow toggle on the right. Then ref (mono) + status chip; title 28/700; one facts row (`dl`): Dono, Pedido por, Prazo. Each fact appears once; "Pedido por" is the only name for the requester role (the code's `FIELD_LABELS.requester` changes from "solicitante" to "pedido por"). Then the wait box (live), "Pronto quando", timeline; followers in a 220px aside on desktop ("dono", "pediu", "seguiu" say why each person follows), stacked below on phone.
- **`/feed` layout.** One centered column, max 680px, at every width. No side rail. The page `h1` "Feed" is visually hidden: the current nav item already says where you are.
- **Token box, empty states.** Token box: white card, done mark, token on `--muted` that wraps, outline "Copiar" then "Copiado" + toast. Empty states: flat `--muted` callout, heading + one sentence + next action (first day: token, conectar, `/checkin`). Filtered empty, two cases: in Hoje or Ontem, "Nenhum registro em Kite hoje" / "Os mesmos filtros valem para a semana toda." with "Ver a semana" (outline, the next action, filters kept) and "Limpar filtros" (ghost); in Semana, "Nenhum registro de Gabe em Grove nesta semana" / "Tente outra pessoa ou outro projeto." + "Limpar filtros". Lists read as words: "de Gabe e V2 em BIRCH e Sage". The pulse disappears with no event in the period. The attention block stays above both.
- **Loading (feed).** First open and "Tentar de novo". The skeleton has the shape of what will land: the app keeps the last loaded shape per viewer and width class (the queue's row count and, per row, the height and top margin of each block; the height of each pulse line; the height of each top-level history row of the first screenful, 900px), the skullet approach from `visant-motion`, and draws still bars inside those boxes (one bar per text line, a `--muted` box for a wait callout). Measured in the specimen (routine pass): the filter bar's y, the pulse's y and height, every pulse line and every first-screenful history row differ by 0px between loading and loaded, in both frames, at 1280 and 390, light and dark, in Hoje and in Semana, also on the retry path (error, then loading). The filters are real and usable (a choice made while loading applies when the list arrives); the history shows the real "Hoje" header with "carregando…". Placeholders are `aria-hidden`, the regions are `aria-busy`, and a visually hidden `role="status"` per feed says "Carregando o feed" and then "Feed carregado". No shimmer or pulse. If loading passes 10 s it becomes the error state (never an eternal skeleton). Known shifts: on a first visit there is no stored shape, so the default rows (two in the queue, three in the history) show and the content may move once; a queue that was not empty last time and is empty now drops its placeholder. A filter change reloads only the history, so only its placeholder shows.
- **Error (feed).** Replaces the attention block, filters and history (they all come from the same database): `--muted` callout, Lucide `circle-alert` in `--destructive`, "Não deu para carregar o feed" / "O servidor do Caldo não respondeu." (a timeout or network failure; a 5xx says "O servidor do Caldo deu erro ao ler o feed."). The line says only what the client knows: a failed read cannot know whether anything was lost, so it never promises that. Then an outline "Tentar de novo" with Lucide `rotate-cw`. `role="alert"`. No count, no "Nada no feed", no zero anywhere on the screen. The callout is shorter than the column it replaces, on purpose: reserving the loaded height around two lines would show a large empty box (an exception to visant-motion "keep the box"). The service must throw rather than return `[]` on failure (catalog 12), or this state is unreachable.
- **Card page states.** Loading: the crumb row and the follow toggle are real; ref, title and facts are placeholders in their final size; the timeline uses the feed's placeholder rows. Error: the same error callout under the crumb row, "Não deu para abrir GROVE-18", with "Tentar de novo"; the crumb back to the feed stays usable. No access or no such card: `not_found` ("Card não encontrado"), never an empty card.
- **Nav.** Wordmark, Feed, Projetos, the viewer's avatar in `--brand` (`--brand-foreground` initials): the same on all three screens, phone included (it fits at 358px). `aria-current="page"` on Feed in the feeds; none on the card page.
- **Specimen chrome.** Each feed frame's label carries "simular: carregado · carregando · erro", tiny mono text buttons outside the app surface (`aria-pressed`, group named as a specimen control). It is not part of the product.

## Do / do not

- Do put a word inside every pastel fill and a shape on every status. Do not add a status color without a new silhouette.
- Do use `--brand` for focus, selection, current nav, you. Do not use it for a CTA, a project color, a chart series, a request or decoration.
- Do keep `via <client>` on every line at every width (inside a run or a one-person group, once on the container line), bound to the verb phrase so it never sits alone; wrap links and tokens at their separators, never truncate and never break a ref.
- Do say "Mostrar os N" / "Recolher" for every expand/collapse and "pediu para" for every request. Do not add a synonym.
- Do show one sign per state: the pressed toggle in the bar is the filter signal; the error callout is the failure signal (never a zero, never the empty state).
- Do keep the reader's place after any action (see "Focus management"). Do not replace a list the reader is inside.
- Do compute day counts and pulse counts from the same events the history renders. Do not show "sem registro" names, per-person totals or rankings. Do not call the feed "Diário".
- Do lead every row with the project mark. Do not give a project a color.
- Do write every row as a sentence someone could say aloud. Do not build a line out of chips and connecting words.
- Do use `--alert` only for "espera venceu" and "parado", and only where the state is live; do not use it for errors (that is `--destructive`) or in history.
- Do write history in the past tense with absolute dates. Do not put relative time, overdue state or alerts in a history line.
- Do use a Lucide icon for every UI icon. Do not type an arrow character into UI copy.

## Accepted exceptions

These are deliberate and stay; each has its reason here and, in the specimen, on the line.

- **The six status marks are hand-authored SVG.** They are a shape system that must survive without color ("Ver sem cor"), not icons a library provides. Everything else in the sprite is Lucide.
- **The middle dot `·` as a separator in metadata lines** (day context, run summary, tile last event, specimen captions). Whether to drop it is the owner's pending decision; copy-lint reports it as `bullet-separator` and nothing else.
- **Raw hex / OKLCH values inside token definitions** (`:root` blocks) and in swatch labels: that is where tokens are defined and shown.
- **Mock-only inertness.** Card links and some person buttons in the element demos do nothing on click because the page is a mock; they keep their hover, focus and 24px touch size. The filter-bar demos in the elements section toggle but filter nothing. In the three screens, names and project marks toggle the feed filter (card page: a real link whose click the mock turns into a jump to the desktop feed frame), runs expand, the bar and the pulse filter, the period switches, "simular" opens the loading and error states, "Tentar de novo" loads.
- **`vazio-lateral` from tela-scan with every rule forced on the desktop feed frame** (the page scan reports 0): the feed is one centered 680px reading column by design ("`/feed` layout"); filling the frame's side room would bring back the right rail removed in round 1.
- **`numeros-em-frase` from tela-scan with every rule forced on the desktop feed frame** (the page scan reports 0): it reads the project pulse as one sentence with seven quantities. The pulse's job (feed-routine F5) is outcome counts in words; each count has its own status mark and its own slot on its project's line.
- **`pilha-de-selos` from tela-scan with every rule forced on the phone frame** (page scan 0): in "Semana" it takes each whole day section as one "row" and counts its outcome chips. Each event row has exactly one chip.
- **`proximidade-invertida` from ritmo-scan on one narrow row** (a project kicker above a two-line title): the 8px it reads as "inside" is the title's own line leading; the kicker belongs to the title by design.
- **The baseline script skips project marks and tooltips.** A monogram letter is part of an image and a tooltip is an overlay; neither is an item of the inline run it sits beside.
- **`texto-denso` from tela-scan with every rule forced on a frame** (the page scan reports 0). The densest band is the history's own event text (titles, bodies, meta) under chips, marks and wait boxes; turning it into graphics would remove the content. Its fixable cause in round 1 (`via` alone on a line) is gone.

## What this system is bad at

- **Personality is borrowed.** It reads as "Notion-like" on purpose; SOLAR's identity lives only in the accent hue and the wordmark.
- **The accent palette is narrow.** Three hue windows (101° to 127°, 175° to 214°, 255° to 287°) are all an org can pick from; reds, oranges, yellows, greens, sky blues, purples and pinks are refused because a status already owns them.
- **Pastel fills are faint on the warm page in light mode** (Notion's purple tag on `#f8f7f4` is a soft step). The text and mark carry the chip; a user on a washed-out screen sees pale chips.
- **The field boundary is now visibly darker** (3.1–3.6:1) than a Notion field. It is the cost of passing 1.4.11.
- **Inks are muted.** Solving each tag text color to 4.9:1 on its fill makes them browner than Notion's own colored text; orange and yellow inks are close in light mode (orange is reserved for that reason).
- **Fonts differ per platform.** Windows and Android users see Segoe UI or Roboto, so the Apple feel is Apple-only.
- **Placeholder bars are faint** (1.1:1 light; decorative by design, the word "carregando…" carries the state). On a washed-out screen the loading feed reads as the header and the word, with little shape below.
- **The history starts lower.** Attention block, filter bar and pulse come first by decision (F1). At 1280 the first history row starts at y=791 of the app (it was 566) and at 390 at y=1009 (it was 686), so on a phone the first screenful is the queue, the bar and the pulse, with no history row. Rows are shorter, so once the history is in view more of it fits (8 rows in its first 900px at 1280, against 7).
- **Project icons are other people's art.** A busy or white icon (Sage's wordmark, Kite's white tile) is legible at 20px only as a shape; the name beside it carries the identity.

## Build order and ShadCN components

1. `globals.css`: the token block above, the new `--color-*` entries in `@theme inline`, the solid focus outline in the base layer, and a shell rule `:is(button, [role=button], a[href], select) { cursor: pointer }`. `layout.tsx`: drop Geist; `--font-sans` and `--font-mono` become the system stacks.
2. Remove `ring-ring/50` from `button`, `input`, `select`, `badge`; replace `transition-all` in `button` and `badge` with `transition-colors`.
3. `status-mark.tsx` (SVG sprite: the six status shapes only), `status-chip.tsx`, `alert-chip.tsx`, `client-stamp.tsx`. Every other icon is a `lucide-react` import.
4. `project-mark.tsx` (icon or monogram, ring), `feed-row.tsx`: the row anatomy above (mark, name on change, title, outcome column, time column, meta sentence, payload); `format.ts` gets the verb phrases per kind, `chunk()` (runs with the project condition, groups), day aggregates and the pulse aggregate; `FIELD_LABELS.requester` becomes "pedido por"; `wait-box.tsx` (card page) and the wait sentence (history). Data: `project` needs an icon field; the feed service needs the period and multi-value project and person filters, and a pulse query (latest outcome per card, per project, in a period).
5. `/feed`: `attention-block.tsx` (server-computed queue for the viewer), `filter-bar.tsx` (period segmented control, toggle groups, overflow list), `project-pulse.tsx`, day headers, `run-line.tsx`, `group-line.tsx`; `loading.tsx` (Suspense fallback with the placeholders above), `error.tsx` (the error callout, `reset()` behind "Tentar de novo"), the two filtered-empty cases; the focus rules above.
6. `/c/[ref]` header (crumb row with `follow-toggle.tsx`, one facts row), wait box, timeline, followers; board tile on `/p/[project]`; restyle `/settings/tokens` with the token box.

ShadCN: **keep** `button` (variants through tokens; `default` = graphite ink), `input`, `toggle-group` for the period and the filter groups (or plain buttons with `aria-pressed`), `popover` + `command` for the overflow list (rendered in the flow, see Filter bar); the feed no longer uses a `select` (delete the Radix `select.tsx` when the bar lands), `table` (tokens page); **restyle** `badge` as the base for status chip and size chip (variant per status via the alias tokens), `card` only for tile, token box and the attention list (no shadow, 10px radius); **add** later only `dropdown-menu` (avatar menu) and `tooltip` (absolute time on hover), both using `--shadow-pop`.

## UNKNOWN

- **The sixth status is `discarded`, not `archived`.** The brief named "archived"; the code (`src/domain/status.ts`) has `discarded` / "Descartado", and this system follows the code. There is a separate `archivedAt` on cards that no status represents.
- **"Updates without a body" was read as events with no text of their own** (`subtask_done`, `field_changed`) plus quick records, because `log_update` always requires text. If ralf meant something else (for example, updates whose text is only a link), the run rule's type list changes; the time and person/client conditions do not.
- **Minimum run length of 3** is kept from Neutro; the brief did not set one.
- **The 60-minute window is measured from the run's first (newest) event,** not between neighbours.
- **Dark tag fills are Notion's block colors** (from ralf's budget-proposal template), not Notion's darker select-tag colors; the light fills are Notion's select-tag colors (the template's `--bar-*` values match them). Both are from memory of Notion's palette plus the template, not read from Notion itself.
- **SF Pro rendering was checked only in headless Chromium on macOS.** Segoe UI and Roboto were not rendered.
- Contrast is WCAG 2.x; APCA was not computed. Ratios assume opaque colors on the named surface; the `color-mix()` hover of the primary and secondary buttons was not measured.
- **The people and their activity.** Names, projects and links are fictional (the Solar organization); Google, Figma, YouTube, Instagram and X URLs are made up in a real shape.
- Whether orgs need a logo slot; this system, like Neutro, offers only the accent dot next to the wordmark.
- **Where a project's icon comes from in the app** (upload, GitHub org avatar, site icon). The specimen uses no project icons: each project falls back to its initial on a tinted square.
- **Whether "Semana" overlaps the weekly minutes planned for v2.** Here it is a view of the same events; the minutes are a written document.
- **The pulse's "novo" bucket** (cards created for oneself, or moved back to A fazer / Entrada) was not in the brief's list of outcomes; it is there so such a card is not silently missing from its project's line.
