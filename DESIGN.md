# DESIGN.md — Caldo design direction

> 2026-11-20. Direction "Documento" (a Notion page), chosen after three shadcn prototypes. Reference mock: `docs/ui/ds/v4-documento.html` (the approved screen, interactive: filters, density, motion). When this file and an older file in `docs/ui/ds/` disagree, this file wins; `docs/03-spec.md` still wins over both on behavior.

## TL;DR

- **Notion page, shadcn parts.** Warm graphite on white (dark: Notion graphite), one centered column, no boxes around lists, hairlines between rows, system font. Components are shadcn (`src/components/ui`) on the semantic tokens of `src/app/globals.css`; app-specific pieces live in `src/components/ui-caldo`.
- **Color means outcome, nothing else.** Five families: Concluiu (green), Começou (blue), Em espera (amber), Pedido (purple), neutral (gray: Registro, Novo card, Editou, Descartou). Project and person identity is an icon or a photo, never a hue.
- **Color sits in one fixed column.** Every timeline row starts with its outcome tag at the same x, so a day reads as a vertical stripe of outcomes.
- **"You" is the only brand blue.** `Pedido → você` is the only solid tag; rows addressed to you (a request to you, a mention of you) get a brand wash and a 2px brand edge.
- **Two row weights.** State changes: title in ink 600, up to 2 detail lines, links. Neutral events: gray tag without fill, title 500, 1 detail line in faint text.
- **Motion explains change.** Rows glide to their new place when filters, density or new data change the list; nothing pops. Three easings, four durations, opacity only under reduced motion.

## Principles

1. **Read the day by color, confirm by words.** Every tag has an icon and a word; remove the color and the screen still says everything.
2. **Hierarchy from size and weight, two text tones per surface** (`--foreground`, `--muted-foreground`; `--faint` only for neutral-row detail).
3. **Hairlines and whitespace before boxes.** One shadow level, for popovers only.
4. **One scale.** Use only the type, spacing and radius values below. A new value needs a reason written here.
5. **Controls share one surface.** Every control in a bar is 32px tall on `--muted` without a border; a control gets a border and the card fill only when it holds a selection (so "a filter is on" is visible from afar).
6. **shadcn first.** Use the shadcn component when one fits (Button, Input, Popover, Command, Checkbox, Tooltip, Separator); restyle through tokens, not by forking markup. Add components with `pnpm dlx shadcn@latest add <name>`.

## Tokens

Names are shadcn's plus Caldo additions. Values are the approved mock's; `globals.css` is the source of truth once implemented.

### Surface and text

| Token | Light | Dark | Role |
|---|---|---|---|
| `--background` | `#ffffff` | `#191919` | page |
| `--card` / `--popover` | `#ffffff` | `#202020` | popovers, link chips, a set filter |
| `--sidebar` | `#f8f8f7` | `#1d1d1d` | sidebar |
| `--foreground` | `#37352f` | `#e3e2e0` | text 1 |
| `--muted-foreground` | `#787774` | `#9b9a97` | text 2 |
| `--faint` | `#a5a4a0` | `#6f6e6b` | neutral-row detail, separators in text |
| `--muted` | `#f7f7f5` | `#222222` | control surface (search, triggers, segmented) |
| `--accent` | `rgba(55,53,47,.05)` | `rgba(255,255,255,.045)` | hover |
| `--border` | `#ebebea` | `#2a2a2a` | hairlines |
| `--input` | `#d9d8d4` | `#4a4a48` | border of a set control, checkbox |
| `--brand` | `#2383e2` | `#4ea1e8` | you, focus, "visto até aqui", unseen dot |
| `--brand-wash` | `rgba(35,131,226,.07)` | `rgba(78,161,232,.08)` | rows addressed to you |

### Outcome families (fill + text of the same hue)

| Family | Events | Light fill / text | Dark fill / text |
|---|---|---|---|
| done | Concluiu, Feito | `#dbeddb` / `#2b6a3a` | `#1f3a29` / `#86d4a0` |
| doing | Começou, Reabriu, "→ Fazendo" | `#d3e5ef` / `#16597f` | `#1b3347` / `#8ec6ef` |
| wait | Em espera, Saiu da espera | `#fbecc8` / `#7d5a00` | `#45341a` / `#f0c46e` |
| req | Pedido → pessoa | `#e8deee` / `#6b4589` | `#35284a` / `#cbaaf2` |
| req, to you | Pedido → você | solid `#7c4fc4` / `#ffffff` | solid `#8d63d6` / `#ffffff` |
| neutral | Registro, Novo card, Editou, Descartou, other status moves | no fill / `#6b6a66` | no fill / `#a3a29f` |
| alert | overdue (card page, live state only) | solid `#c4620f` / `#ffffff` | solid `#e08a3c` / `#191919` |

Every fill/text pair must keep 4.5:1. Descartou is neutral with the card title struck through in `--faint`.

### Type (system stack: SF Pro on Apple)

| Size/line | Weight | Use |
|---|---|---|
| 32/40 | 700, tracking −0.01em | page title (26/32 under 900px) |
| 20/28 | 650 | day heading, card page title |
| 15/20 | 700 | summary counts |
| 14/20 | 400 · 500 · 600 | UI text, row title (600 state change, 500 neutral) |
| 13/19 | 400 | detail, controls |
| 12/16 | 400 · 600 | time, counts, tags, link chips |
| mono 12 | 400 | ref, sha, token only |

### Space, radius, shadow

- Spacing steps: 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56 px.
- Radius: 4 (tags, checkbox, small marks), 6 (`--radius`: controls, rows, chips), 8 (popover), 999 (avatars).
- Shadow: popover only, `0 0 0 1px var(--border), 0 12px 32px rgba(0,0,0,.14)`.
- Content column: max 980px, padding 48px 40px (28px 18px under 900px). Sidebar 232px, icon rail 52px under 900px.

## Screen anatomy: Atividade (`/feed`)

```
Atividade                                   (32/40)
O que aconteceu nos projetos que você lê    (13, muted)

[🔍 Buscar card, ref, #PR        /] [📁 Projeto ▾] [👥 Pessoa ▾] [Frente ▾]* │ [Hoje|7 dias|30 dias] [▤|☰]
N de M momentos · Kite, Lima  Limpar          (only when a filter is on)

Hoje  quinta, 19/11 · 20 momentos
[✓ 5 concluídos] [▷ 3 começaram] [⏸ 1 em espera] [▣ 4 pedidos · 2 para você] [💬 7 registros e edições]

┌ meta 156px ─────┐ ┌ body ───────────────────────────────────────────────┐
  [✓ Concluiu]       [K] Repetir leitura de configurações
  (LI) Lima · 20:15•  PR #717: uma falha ao ler as configurações agora é…
                       [⑂ kite-app #717]
```
`*` Frente appears only when a project is selected.

- **No view tabs.** The timeline always shows everything the viewer can read ("Tudo"). Old `tab=` links land on Tudo.
- **Filter bar, one line, two groups.** What to show: search (grows), Projeto, Pessoa (and Frente after a project). A 1px divider. How to show it: period segmented, density segmented (icons `rows-2` Confortável, `rows-4` Compacta, name in tooltip and `aria-label`). Under 900px the search takes the first line; filters left, display controls right.
- **Multiselect filter (Projeto, Pessoa, Frente).** shadcn faceted filter: trigger with icon + label; with one selection it shows that item's mark and name, with several the stacked marks (max 3) and the count. The list has a search field, a checkbox, the mark (project icon or person photo), the name and the count per option; options with 0 under the other filters are dimmed but clickable; "Selecionados" pinned on top when the list opens, order frozen while it stays open; "Limpar" in the footer. Pessoa lists "Você" first, then by activity. Clicking a project mark or a person in any row toggles that filter.
- **Day header.** Day name (20/28) + date and count (13 muted); then the summary: one count per outcome family in the family's fill, neutral events folded into "registros e edições". Counts reflect the active filters.
- **Row, comfortable.** Grid `156px | 1fr`, column gap 16, padding 10. Left column stacked: the outcome tag, then avatar 18px + name + "· time" (12px); unseen rows show the time in ink 600 with a brand dot. Right column: project mark 18px + title, the phrase for edits ("· mudou o prazo"), detail clamped (2 lines state change, 1 line neutral), link chips. Rows are separated by a hairline; hover is `--accent`.
- **Row, compact.** One line: time, avatar, tag, project mark + title · person, detail truncated, first link chip at the right. Grid `236px | 1fr`, padding 5.
- **Visto até aqui.** A brand line with the label at the left, drawn once on load.
- **Density** is a per-viewer preference, persisted (cookie), applied on the server so there is no flash.

## Motion

| Token | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(.22,1,.36,1)` | anything that arrives or moves |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | leaving only |
| `--ease-pop` | `cubic-bezier(.34,1.56,.64,1)` | confirmations only (a check, a mark joining a trigger) |
| `--dur-1` | 120ms | hover, press, leaving |
| `--dur-2` | 180ms | popover open, toggles, chevron |
| `--dur-3` | 280ms | layout: rows gliding, segmented thumb |
| `--dur-4` | 700–900ms | one-off draws (Visto até aqui) |

Rules:
1. **List changes are view transitions.** Filters, period and density are URL or cookie navigations, so they run inside a transition: each row is wrapped in React's `<ViewTransition>` with a stable name from its moment key; rows that stay glide (`--dur-3`, `--ease-out`), new rows fade in and rise 6px, removed rows fade out (`--dur-1`, `--ease-in`). No animation library; see `node_modules/next/dist/docs/01-app/02-guides/view-transitions.md`.
2. **Popover** opens from its trigger: opacity 0→1, translateY −4px→0, scale .97→1 in `--dur-2`; options follow with a 20ms stagger capped at 80ms; closes in `--dur-1`. Esc and outside click close it. Chevron rotates 180°.
3. **Check:** the box scales from .7 with `--ease-pop` and the tick draws (stroke-dashoffset) in 220ms.
4. **Segmented controls** (period, density): one thumb slides between options in `--dur-3`.
5. **Numbers that change** (summary, "N de M") tick in 6px from the direction of the change.
6. **Press:** `scale(.97)` on buttons and options.
7. **First load:** rows fade up with a 14ms stagger capped at 220ms; "Visto até aqui" draws left to right once.
8. **`prefers-reduced-motion: reduce`:** opacity only, no movement, no stagger.
9. Never animate color meaning (a tag never fades between families) and never loop.

## Do / don't

- Do keep color inside the tag column and the summary; don't color titles, names, rows or icons by outcome.
- Do use the project's icon and the person's GitHub photo; initials only as fallback.
- Don't add a second accent. Brand blue is "you / here / focus".
- Don't add borders to idle controls or boxes around lists.
- Don't introduce sizes outside the scale, hard-coded colors, or a new shadow.
- Don't animate on hover beyond background and color.

## UNKNOWN

- "Que sigo" left with the view tabs; if it comes back it becomes a pinned option at the top of Pessoa.
- Grouping by project inside a day was prototyped (`v4-documento.html`, "Por projeto") and not chosen as default; not built.
- Meu dia, Cards, Time, Projeto and the person page came back on 2026-11-21 (CALDO-36) with their app-v3 layout on the new tokens; they do not follow this file's anatomy yet.
