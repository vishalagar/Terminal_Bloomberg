# Design Revamp Spec — "Instrument Panel" → "Clean Desk"

Status: spec only, no code changed. Target files are called out inline so a
coding agent can execute top to bottom. Everything here is designed to be a
**drop-in via `tokens.css` first**, with a short, exact list of per-component
CSS edits second (no `.tsx` changes anywhere in this spec).

---

## 1. Design direction

Trade the olive-black phosphor-CRT instrument panel for a **cool neutral dark
desk**: near-black surfaces with a faint blue undertone, layered in soft
elevation steps instead of hairline-bordered panes, with gently rounded
corners (10–16px, not 2px) and real breathing room in place of edge-to-edge
density. Collapse the amber+cyan dual-brand-hue into **one confident accent —
a clean azure blue (`#3D8BFF`)** used only for interactive/brand moments
(buttons, active states, focus, links, the wordmark); the old amber hue is
demoted to a narrow **warning/off-hours gold**, used sparingly (pre-market,
stale-data, "you hold this" news tag) the way a real trading app reserves
amber for caution, not chrome. Red/green stay strong and mostly unchanged.
Typography drops the condensed-grotesk "gauge" font (Bahnschrift) in favor of
Segoe UI Variable throughout, keeping Cascadia Mono strictly for numbers —
fewer typefaces, calmer letter-spacing, and section headers that are no
longer shout-colored, reads immediately as a refined SaaS dashboard rather
than a terminal emulator, while the dense tables/badges/mono numerals keep it
a serious tool, not a toy.

---

## 2. Tokens — `src/renderer/styles/tokens.css`

Full replacement. Variable **names already used across components are kept**
(`--bg-void`, `--up`, `--text-primary`, `--radius`, `--font-mono`, etc.) so
most components update just by pasting this file — the few spots where a
single old variable (`--amber`/`--cyan`) needs to resolve to *two different*
new meanings depending on context are called out explicitly in the migration
map in §2b, since a token-only change can't make that split by itself.

```css
/**
 * Design tokens — "Clean Desk". Direction: a modern, layered-dark fintech
 * dashboard, not a CRT terminal. Cool neutral near-black surfaces (not
 * olive), one confident accent (azure blue) for every interactive/brand
 * moment, a narrow warning-gold reserved for caution/off-hours states, soft
 * 10–16px corners, and real elevation via shadow instead of hairline grids.
 *
 * Fonts are system stacks only (CSP: default-src 'self', no font-src
 * exception, must work offline). Segoe UI Variable carries both display and
 * body roles — dropping Bahnschrift's condensed-industrial flavor is most of
 * what makes this read "modern SaaS" instead of "gauge cluster". Cascadia
 * Mono/Code remains strictly for numeric/tabular data.
 */

:root {
  /* Surfaces — layered, cool neutral dark (not olive) */
  --bg-void: #0a0c10;      /* page background */
  --bg-panel: #10131a;     /* panel/header chrome */
  --bg-raised: #171b24;    /* row hover, raised chips */
  --bg-inset: #0c0e14;     /* recessed wells: inputs, chart canvas */
  --bg-elevated: #1b2029;  /* NEW — modals, dropdowns, popovers (needs shadow) */

  /* Structure */
  --line: #232735;
  --line-bright: #333a4c;

  /* Accent — ONE confident hue, all interactive/brand states */
  --accent: #3d8bff;
  --accent-dim: #163258;                     /* deep tint: borders, dim fills */
  --accent-soft: rgba(61, 139, 255, 0.12);   /* tinted backgrounds */
  --text-on-accent: #04101c;                 /* NEW — text on solid accent fills */

  /* Warning — narrow, caution/off-hours only (was "amber" as a brand hue) */
  --warning: #e8a33d;
  --warning-dim: #4a3418;
  --warning-soft: rgba(232, 163, 61, 0.12);
  --warning-soft-strong: rgba(232, 163, 61, 0.18); /* NEW — hover state of the above */

  /* Direction coding — kept strong, slightly cooled to sit on the new neutral bg */
  --up: #2ecc81;
  --up-dim: #12341f;
  --down: #ff5252;
  --down-dim: #3a1518;
  --flat: #8b93a7;

  /* Text */
  --text-primary: #edeff4;
  --text-secondary: #97a0b3;
  --text-tertiary: #5b6274;

  --stale-overlay: rgba(8, 10, 14, 0.6);
  --danger: #ff5252; /* = --down */

  /* Type roles — Segoe UI Variable end to end; Cascadia Mono for data only */
  --font-display: 'Segoe UI Variable Display', 'Segoe UI Semibold', 'Segoe UI', Arial, sans-serif;
  --font-body: 'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', system-ui, -apple-system, Arial, sans-serif;
  --font-mono: 'Cascadia Mono', 'Cascadia Code', ui-monospace, Consolas, 'Roboto Mono', monospace;

  /* NEW — type scale (use for anything touched; don't chase every existing hardcoded size) */
  --text-2xs: 9px;
  --text-xs: 10px;
  --text-sm: 11px;
  --text-base: 12px;
  --text-md: 13px;
  --text-lg: 15px;
  --text-xl: 20px;
  --text-2xl: 28px;

  /* NEW — spacing scale */
  --space-1: 2px;
  --space-2: 4px;
  --space-3: 8px;
  --space-4: 12px;
  --space-5: 16px;
  --space-6: 24px;
  --space-7: 32px;

  /* Radii — soft, layered by size of the thing being rounded */
  --radius-sm: 6px;    /* NEW — badges, pills, chips, small buttons, tabs, inputs */
  --radius: 10px;      /* cards, panels, chart canvas, dropdowns */
  --radius-lg: 16px;   /* NEW — modal panel, top-level cards */
  --radius-pill: 999px; /* NEW — scrollbar thumb, fully-round switches */

  /* NEW — elevation, since sharp CRT panels had none */
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.35);
  --shadow-md: 0 6px 20px rgba(0, 0, 0, 0.4);
  --shadow-lg: 0 16px 48px rgba(0, 0, 0, 0.5);
  --shadow-focus: 0 0 0 3px var(--accent-soft); /* optional glow-style focus, see §3 */
}
```

### Light theme (cheap, tokens only — no toggle wired up in this spec)

Append to `tokens.css`. Nothing currently switches this on; it's provided so
a theme toggle is a small follow-up, not a redesign.

```css
:root[data-theme='light'] {
  --bg-void: #f4f6f9;
  --bg-panel: #ffffff;
  --bg-raised: #eef1f6;
  --bg-inset: #f7f9fc;
  --bg-elevated: #ffffff;

  --line: #e1e5ec;
  --line-bright: #c7cdd9;

  --accent: #2563eb;
  --accent-dim: #d6e4ff;
  --accent-soft: rgba(37, 99, 235, 0.1);
  --text-on-accent: #ffffff;

  --warning: #b4740f;
  --warning-dim: #fbebd2;
  --warning-soft: rgba(180, 116, 15, 0.12);
  --warning-soft-strong: rgba(180, 116, 15, 0.18);

  --up: #16a34a;
  --up-dim: #e3f6ea;
  --down: #e11d48;
  --down-dim: #fce4e8;
  --flat: #6b7386;

  --text-primary: #131722;
  --text-secondary: #565f73;
  --text-tertiary: #8a93a6;

  --stale-overlay: rgba(255, 255, 255, 0.6);
  --danger: #e11d48;

  --shadow-sm: 0 1px 2px rgba(20, 24, 32, 0.08);
  --shadow-md: 0 6px 20px rgba(20, 24, 32, 0.1);
  --shadow-lg: 0 16px 48px rgba(20, 24, 32, 0.14);
}
```

### 2b. Migration map — where each old `--amber`/`--cyan` usage goes

`--cyan` was already 100% "interactive/accent" everywhere it's used, so every
`var(--cyan*)` reference simply becomes `var(--accent*)` (mechanical
find‑replace, same meaning). `--amber` was overloaded — it meant *both*
"brand chrome" and "caution" depending on where it appeared — so those need
individually repointing per the table below. This is the one place per-file
edits are required; everything else follows from §2 alone.

| File | Selector | Old | New | Why |
|---|---|---|---|---|
| `market/MarketStatusBar.module.css` | `.wordmark` | `--amber` | `--accent` | brand mark |
| `market/MarketStatusBar.module.css` | `.phasePre`, `.phasePost` | `--amber`, `--amber-glow` | `--warning`, `--warning-soft` | off-hours session state = caution |
| `market/MarketStatusBar.module.css` | `.dotStale` | `--amber` | `--warning` | stale-data = caution |
| `portfolio/PortfolioTable.module.css` | `.title` | `--amber` | `--text-primary` (+ `font-weight: 600`) | see "declutter titles" below |
| `portfolio/PortfolioTable.module.css` | `.addButton` (+ hover) | `--amber`, `--amber-dim`, `--amber-glow` | `--accent`, `--accent-dim`, `--accent-soft` | primary CTA |
| `portfolio/PortfolioTable.module.css` | `.sortActive`, `.symbolCell:hover .symbol` | `--cyan` | `--accent` | interactive |
| `watchlist/WatchlistTable.module.css` | `.title` | `--amber` | `--text-primary` | declutter |
| `watchlist/WatchlistTable.module.css` | `.input:focus/.select:focus`, `.symbolCell:hover .symbol` | `--cyan` | `--accent` | interactive |
| `news/NewsFeed.module.css` | `.title` | `--amber` | `--text-primary` | declutter |
| `news/NewsFeed.module.css` | `.source` | `--amber` | `--text-secondary` | declutter — was decorative |
| `news/NewsFeed.module.css` | `.tracked`, `.trackedChip` | `--amber`, `rgba(255,180,0,.05)`, `rgba(255,180,0,.09)` | `--warning`, `--warning-soft`, `--warning-soft-strong` | intentional "you hold this" callout — keep gold |
| `news/NewsFeed.module.css` | `.tabActive`, `.item:hover .headline` | `--cyan`, `rgba(77,216,224,.08)` | `--accent`, `--accent-soft` | interactive |
| `stock/StockDetailModal.module.css` | `.subLabel` | `--amber` | `--text-tertiary` | section eyebrow, not a CTA |
| `stock/StockDetailModal.module.css` | `.rangeActive` | `--cyan`, `rgba(77,216,224,.08)` | `--accent`, `--accent-soft` | interactive |
| `common/Modal.module.css` | `.title` | `--amber` | `--text-primary` | declutter |
| `common/PriceCell.module.css` | `.badgePre` | `--amber`, `--amber-glow`, `--amber-dim` | `--warning`, `--warning-soft`, `--warning-dim` | pre-market = caution |
| `common/PriceCell.module.css` | `.badgePost` | `--cyan`, `rgba(77,216,224,.1)`, `--cyan-dim` | `--accent`, `--accent-soft`, `--accent-dim` | extended hours reads as "still live" = accent |
| `common/SettingsPanel.module.css` | `.toggleOn` (+ `::after`) | `--amber-dim`, `--amber-glow`, `--amber` | `--accent-dim`, `--accent-soft`, `--accent` | "on" = active/interactive |
| `common/SymbolSearchInput.module.css` | `.input:focus`, `.optionExchange` | `--cyan`, `--cyan-dim` | `--accent`, `--accent-dim` | interactive |
| `portfolio/AddStockModal.module.css` | `.input:focus/.select:focus` | `--cyan` | `--accent` | interactive |
| `portfolio/AddStockModal.module.css` | `.modeButtonActive` | `--amber`, `--amber-dim`, `--amber-glow` | `--accent`, `--accent-dim`, `--accent-soft` | selected state |
| `portfolio/AddStockModal.module.css` | `.submitButton` (+ hover) | `--amber`, `--amber-dim`, `--amber-glow` | `--accent`, `--accent-dim`, `--accent-soft` (consider solid fill, see §3) | primary CTA |

Once these are moved, delete `--amber`, `--amber-dim`, `--amber-glow`,
`--cyan`, `--cyan-dim` from `tokens.css` — nothing should reference them.

**Declutter principle** driving all the "→ `--text-primary`" rows: stop
color-coding every panel/modal title. Reserve the accent strictly for
things you can click or that are actively selected/live (buttons, active
tabs, focus, links, the single wordmark). Section headers (HOLDINGS,
WATCHLIST, NEWS, modal titles) become plain bold neutral text. This one
change removes more "terminal" feeling than any other single edit.

---

## 3. Per-component notes

**AppShell** (`layout/AppShell.module.css`) — Replace the 1px hairline grid
with real negative space. `.main`/`.left` currently use `gap: 1px; background:
var(--line)` to fake dividers; instead give the shell itself `background:
var(--bg-void)`, set `gap: 12px` on both `.main` and `.left`, and turn
`.panelSurface` into an actual card: `background: var(--bg-panel); border: 1px
solid var(--line); border-radius: var(--radius-lg); overflow: hidden;
box-shadow: var(--shadow-sm);`. Add matching outer padding (`padding: 0 12px
12px` on `.main`) so cards float with margin from the window edge. Right
column can go 360px → 380px now that it's a bordered card with its own
padding. `TickerTape`/`MarketStatusBar` stay full-bleed chrome above the card
grid (no radius there — they're instrument strip, not cards).

**MarketStatusBar** — bump `.bar` height 36px → 44px, padding `0 16px` → `0
20px`. `.wordmark`: drop the `0.08em` letter-spacing down to `0.02em`, weight
700 → 600, switch to `--accent` per the migration map, use `--font-display`
(now Segoe UI, not Bahnschrift). `.phase` pill: padding `1px 6px` → `3px 8px`,
`border-radius: var(--radius-sm)`. `.dot`/`.dotStale`: unchanged behavior,
recolor per map (`--warning` for stale). `.iconButton`: `border-radius:
var(--radius-sm)`.

**TickerTape** — `.strip` height 26px → 28px. `.item` padding `0 18px` → `0
16px`, font-size 11px → 12px for legibility at the new type scale. Everything
else (marquee animation, hover-pause, border-right dividers using `--line`)
is unchanged — just recolored automatically via the token swap.

**Portfolio/Watchlist tables** — Row `td` padding `5px 12px` → `7px 12px` for
breathing room (rows go from ~26px to ~32px tall — still dense, not
cramped). Keep the 1px `border-bottom` row dividers (expected in a real data
table, e.g. TradingView/Bloomberg web both keep hairlines) but they now read
softer since `--line` is a cooler, lower-contrast tone. Header `th`: keep
uppercase + sticky, drop letter-spacing `0.06em` → `0.04em`, weight stays 400
(header should recede, not compete with row data). Hover: unchanged
`background: var(--bg-raised)`. `.addButton` (Portfolio): now `--accent`
family per the map, `border-radius: var(--radius-sm)` — this is the single
strongest color moment in the panel, keep it that way (don't also
accent-color the `.title` next to it — see declutter principle). `.rowButton`
/`.rowButtonDanger`: `border-radius: var(--radius-sm)`. Footer total row:
unchanged structurally, just recolors via `--line-bright`/`--bg-panel`.

**NewsFeed** — `.item` padding `9px 12px` → `11px 12px`. `.tabs`/`.tab`:
`border-radius: var(--radius-sm)`. The tracked/"you hold this" treatment
(`.tracked`, `.trackedChip`) is the one spot worth keeping a warm highlight —
recolor to `--warning`/`--warning-soft` per the map, it now reads as a
deliberate one-off signal rather than the same hue as every other accent in
the app. `.source` loses its color entirely (→ `--text-secondary`) — it was
pure decoration before.

**StockDetailModal** — Chart card (`.chart`, `.chartEmpty`): `border-radius:
var(--radius)` (already using the var, now correctly soft). `.statGrid`:
keep the 1px-gap grid-as-hairline-table pattern (it's a nice compact stat
block), just bump `.stat` padding `8px 10px` → `10px 14px` and
`border-radius: var(--radius)` on the outer grid. `.subLabel` eyebrows ("EPS —
ACTUAL VS ESTIMATE", "DATES & EVENTS") lose the amber color (→
`--text-tertiary`, per map) — they're structural labels, not calls to
action; letter-spacing can stay, it reads fine neutral. `.rangeTab`/
`.rangeActive`: `border-radius: var(--radius-sm)`, recolor per map.
`EarningsChart` bars (`.bar`, `.barEst`): bump corner radius `1px` → `3px`
for slightly softer bar tops; colors (`--up`/`--down`) unchanged.

**Modal** (`common/Modal.module.css`) — `.overlay`: recolor to a cool
`rgba(6, 8, 12, 0.6)` (was warm `rgba(5,6,4,.7)`); optionally add
`backdrop-filter: blur(8px)` for a modern glass feel (pure CSS, no network
resource — fine under `default-src 'self'`). `.panel`: `background:
var(--bg-elevated)` (not `--bg-panel`, so it visibly sits a step above the
page), `border-radius: var(--radius-lg)`, `box-shadow: var(--shadow-lg)`.
`.title`: → `--text-primary`, weight 600 (per declutter principle — modal
chrome titles aren't brand-colored either). `.closeButton`: make it a true
circle (`border-radius: var(--radius-pill)`), swap the border-only look for
a subtle `background: var(--bg-raised)` on hover instead of just a border
color change.

**Buttons / inputs / pills, generally** — Every small control (`.rowButton`,
`.tab`, `.rangeTab`, `.modeButton`, `.phase`, badges in `PriceCell`, the
`SymbolSearchInput` exchange chip) should use `border-radius:
var(--radius-sm)` (6px), not the base `--radius` (10px) — at their padding
sizes, 10px reads bulbous. Larger surfaces (modal panel, chart canvas,
dropdown menu in `SymbolSearchInput`, stat grid) use `--radius` or
`--radius-lg`. Primary CTAs worth extra weight (`AddStockModal
.submitButton`, `PortfolioTable .addButton`) can optionally go from the
current soft-tint style to a **solid fill**: `background: var(--accent);
color: var(--text-on-accent); border: none;` — reserve that treatment for
at most one or two buttons in the whole app so it stays a genuine emphasis
signal, not decoration.

**Scrollbars** (`global.css`) — thumb currently uses `border-radius:
var(--radius)`, which is now 10px on an 8px-wide bar (visually just a
rounded-off block). Change to `border-radius: var(--radius-pill)` so it
reads as a proper thin rounded thumb. Track/thumb colors
(`--bg-panel`/`--line-bright`) carry over unchanged.

**Focus ring** (`global.css`) — current `outline: 1px solid var(--cyan)`
still works once `--cyan` resolves to `--accent`, but for a more contemporary
feel consider swapping to the glow style: `outline: none; box-shadow:
var(--shadow-focus);` on `:focus-visible`. Optional — either reads fine with
the new accent.

---

## 4. Prioritized checklist

1. Replace `src/renderer/styles/tokens.css` with the block in §2 (+ light
   theme block, optional but cheap to include now).
2. Apply the §2b migration map — one pass per file, swapping `--amber*` to
   either `--accent*` or `--warning*` per the table, and `--cyan*` to
   `--accent*` everywhere (mechanical). Fix the ~5 hardcoded
   `rgba(77,216,224,…)` / `rgba(255,180,0,…)` literals called out in the
   table to use `var(--accent-soft)` / `var(--warning-soft*)` instead —
   token-only changes won't reach these since they're not `var()` calls.
   Delete the five retired token names from `tokens.css` once nothing
   references them.
3. `layout/AppShell.module.css`: swap the hairline-grid gap for real spacing
   + card treatment on `.panelSurface` (§3).
4. Small-control radius pass: set `--radius-sm` explicitly on badges/pills/
   tabs/small buttons across `PriceCell`, `MarketStatusBar`, `NewsFeed`,
   `StockDetailModal`, `PortfolioTable`, `WatchlistTable`,
   `AddStockModal`, `SymbolSearchInput` (everything else inherits the new
   `--radius`/`--radius-lg` for free).
5. `common/Modal.module.css`: elevated surface, shadow, cool overlay, neutral
   title.
6. Row/item padding bumps: `PortfolioTable`, `WatchlistTable` (`td` 5→7px),
   `NewsFeed` (`.item` 9→11px), `MarketStatusBar` (36→44px),
   `TickerTape` (26→28px).
7. `global.css`: scrollbar thumb radius → `--radius-pill`; optionally switch
   focus style to the glow variant.
8. Optional polish: solid-fill treatment for the one or two primary CTAs
   (`AddStockModal.submitButton`, `PortfolioTable.addButton`); modal
   backdrop blur; wire an actual theme toggle to the light tokens in
   `SettingsPanel` (tokens already defined, no UI hooked up yet).

---

## 5. Addendum — "Spacious" pass (2026-07-28)

This spec above is the color/theme revamp and was fully implemented (verified:
every migration-map color, every radius/padding bump in §4 landed in the
committed CSS). It deliberately never touched control *size* — every button/
input/tab still hardcoded 1–6px padding and 9–12px fonts, since §4's bumps were
row/item padding only, not a new size tier. A second pass addressed that
directly:

- New control-size tier in `tokens.css`: `--control-h` 44px (default),
  `--control-h-sm` 36px, `--control-h-lg` 52px, `--icon-btn` 44px. Type scale
  retuned upward (`--text-base` 12→14px). Radii softened one more step
  (`--radius-sm` 6→8px, `--radius` 10→12px, `--radius-lg` 16→20px).
- New shared `src/renderer/styles/controls.module.css` — every button/input/
  select/pill/card now `composes:` from one place instead of ~8 independently
  drifted hand-rolled styles.
- `AppShell` stopped being a fixed-100vh 3-way split and became a scrolling
  page with intrinsically-sized cards — that structural change, not a padding
  tweak, is what actually fixed the cramped feeling. A hero KPI row was added
  above the portfolio grid.
- The `TickerTape` referenced in item 6 above no longer exists — it was
  removed in the same 2026-07-28 batch (see `CHANGELOG.md`).

See `ARCHITECTURE.md`'s "UI Screens" section for the full breakdown (exact
before/after sizes for every worst offender) and `CHANGELOG.md` for the
user-facing summary. Not folded into §1–§4 above since those describe a
specific, already-shipped, already-verified pass — this addendum is the
honest record that a second pass happened afterward, for a different reason
(control size, not color).

---

## 6. Addendum — size correction (2026-07-28, same day as §5)

§5's tier was too big. Verdict after using it: *"everything is too big, make it
usable for all laptop screen sizes — my point was make it better and clickable,
you made it all so big."* Fair — a 44px control tier with 56px table rows and
24px gutters means a 1366×768 laptop scrolls for information that used to fit.
The correction:

- **Tier retuned down, not reverted**: `--text-base` 14→13px, `--control-h`
  44→36px, `--control-h-sm` 36→30px, `--row-h` 56→40px, `--head-h` 60→48px,
  `--gutter-app`/`--gap-panel` 24→16px, `--radius-lg` 20→14px. Still ~2× the
  original CRT sizes — the clickability fix survives, the bloat doesn't.
- **Genuinely responsive for the first time.** Two `@media` blocks at the
  bottom of `tokens.css` redefine the whole tier: `(max-height: 900px),
  (max-width: 1500px)` and `(max-height: 800px)`. Because §5 had already routed
  every component through tokens + `controls.module.css`, this is a
  ~60-line token-only change that rescales the entire app — no per-component
  media query anywhere. That property is the main thing §5 bought, more than
  any specific pixel value it picked.
- **Hardcoded values that bypassed the tokens were the real bloat** and got
  tokenized in the same pass: news item `min-height: 76px`, Settings row
  `76px`, Calls regime banner `80px`, Modal/card headers `64px`,
  `padding: 96px` empty states, `padding: 0 20–24px` table cells. Chart
  heights moved from fixed numeric props (`300`/`340`) to `--chart-h` /
  `--chart-h-lg` CSS strings.

Exact before/after table lives in `ARCHITECTURE.md`'s "UI Screens → Sizing"
section.
