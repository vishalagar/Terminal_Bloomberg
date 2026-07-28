# Plan: US ETF search + AI screenshot-to-portfolio import

Status: approved, not yet implemented.

## Context

Two asks:
1. Symbol search silently drops ETFs (e.g. VGT) — user can't add them to watchlist/portfolio even though quote-fetching already supports them.
2. User wants to screenshot a broker/portfolio app and have the app extract holdings automatically instead of typing them in one at a time. User picked OpenAI GPT-4o-mini vision, with the API key entered in the Settings panel (electron-store, same trust model as the rest of the app's local JSON stores — no encryption elsewhere either).

## Part 1 — US ETF support (small, isolated fix)

Root cause: `src/main/services/symbolsService.ts:54` hardcodes `if (quote.quoteType !== 'EQUITY') continue`, dropping every ETF match from Yahoo's search results before it ever reaches the renderer. Quote fetching itself (`quotesService.ts`) is exchange-based, not quoteType-based, so VGT etc. already fetch fine once added — this is purely a search-filter bug.

Fix:
- `src/main/services/symbolsService.ts:54` — allow `'ETF'` alongside `'EQUITY'`.
- Update the file's top doc comment (line ~14-15) and `SymbolSearchResult`'s doc comment (`src/shared/types.ts:153-155`) to say "EQUITY and ETF instruments".

No other changes needed — `SymbolSearchInput`, `AddStockModal`, watchlist add, and the scheduler poll path are all quoteType-agnostic.

## Part 2 — Screenshot → portfolio import via OpenAI vision

### New shared types (`src/shared/types.ts`)
```ts
export interface ParsedHolding {
  symbol: string
  exchange: Exchange
  quantity: number
  avgBuyPrice?: number
}
```

### Main process

**`src/main/store/settingsStore.ts`** (new) — mirrors `portfolioStore.ts`'s electron-store pattern:
- `new Store<{ openaiApiKey: string }>({ name: 'settings', defaults: { openaiApiKey: '' } })`
- `getOpenAiKey(): string`, `setOpenAiKey(key: string): void`

**`src/main/services/aiService.ts`** (new):
- `parsePortfolioScreenshot(imageDataUrl: string): Promise<ParsedHolding[]>`
- Throws immediately with a clear message if no key is set ("Add your OpenAI API key in Settings first.") — this is a real, actionable error, so unlike `symbolsService.searchSymbols`'s "never throws" autocomplete pattern, this one should surface failures (matches how `AddStockModal` already displays thrown Error messages verbatim).
- POSTs to `https://api.openai.com/v1/chat/completions` (same `fetch`-in-main style as `quotesService.ts`) with `model: 'gpt-4o-mini'`, `temperature: 0`, `response_format: { type: 'json_object' }`, and a message containing the image as an `image_url` content part (`{ url: imageDataUrl }` — OpenAI accepts `data:` URLs directly) plus a text instruction to return `{"holdings":[{"symbol","exchange" ("US"|"NSE"|"BSE"),"quantity","avgBuyPrice"}]}`, defaulting exchange to `"US"` when unsure.
- Parses `choices[0].message.content` as JSON; validates each row (non-empty symbol, exchange in the allowed set, quantity finite > 0, avgBuyPrice optional finite > 0) and silently drops malformed rows rather than failing the whole batch.
- Wraps network/API errors (bad key, rate limit, etc.) with a short message from the OpenAI error body when available.

**`src/main/ipc.ts`** — add handlers, following the existing `ipcMain.handle` block style:
```ts
ipcMain.handle('settings:getOpenAiKey', () => settingsStore.getOpenAiKey())
ipcMain.handle('settings:setOpenAiKey', (_event, key: string) => settingsStore.setOpenAiKey(key))
ipcMain.handle('ai:parseScreenshot', (_event, imageDataUrl: string) => parsePortfolioScreenshot(imageDataUrl))
```

**`src/preload/index.ts`** — add matching `settings` and `ai` bridges to the `api` object, same shape as `autolaunch`/`stock`.

### Renderer

**`src/renderer/components/common/SettingsPanel.tsx`** — add a row: "OpenAI API key" label/hint + password-type `<input>` + Save button, loaded via `window.api.settings.getOpenAiKey()` on mount, saved via `window.api.settings.setOpenAiKey()`. Add a `.textInput` class to `SettingsPanel.module.css` (reuse `.select`'s look).

**`src/renderer/components/portfolio/ImportScreenshotModal.tsx`** (new) — reuses `Modal` (like `AddStockModal`) and `SymbolSearchInput`. Three-state flow:
1. **Capture** — a dropzone `<div>` supporting paste (`onPaste`, read `clipboardData.items`), drag-drop (`onDrop`), and click-to-browse (hidden `<input type=file accept="image/*">`); converts the image to a base64 data URL via `FileReader`, shows a thumbnail preview, "PARSE WITH AI" button.
2. **Parsing** — loading state while `window.api.ai.parseScreenshot(dataUrl)` runs; errors (no key, API failure) shown via the same `.error` styling `AddStockModal` uses, with a shortcut link back to Settings when the error is about a missing key.
3. **Review** — one editable row per `ParsedHolding`: `SymbolSearchInput` (lets the user correct/verify the symbol, same as manual add), exchange `<select>`, quantity, avg price, an include checkbox, remove-row button. "ADD N HOLDINGS" iterates checked rows calling `usePortfolioStore().addHolding` (existing action, `src/renderer/stores/portfolioStore.ts:48-50`) one at a time, collecting per-row failures (e.g. duplicate symbol) into an inline list without blocking the rest, then closes once done (or stays open if all rows failed).

Styling: new `ImportScreenshotModal.module.css` reusing `AddStockModal.module.css`'s class conventions (`.form`, `.field`, `.input`, `.select`, `.error`, `.actions`, `.submitButton`, `.cancelButton`) plus new classes for the dropzone and the per-row review table.

**`src/renderer/components/portfolio/PortfolioTable.tsx`** — add an `onImport: () => void` prop and a second header button "IMPORT SCREENSHOT" next to `+ ADD HOLDING` (~line 99-101).

**`src/renderer/components/layout/AppShell.tsx`** — add `importOpen` state, pass `onImport={() => setImportOpen(true)}` to `PortfolioTable`, render `{importOpen && <ImportScreenshotModal onClose={() => setImportOpen(false)} />}` alongside the existing modals (~line 90-97).

## Verification
- `npm run typecheck` (both node + web projects) after the changes.
- Manual: `npm run dev` — search "VGT" in the symbol search box (Add Holding modal or watchlist) and confirm it now appears and can be added, with live quotes flowing.
- Manual: set an OpenAI API key in Settings, open Import Screenshot, paste/drop a real portfolio screenshot, confirm parsed rows populate, edit a row, add holdings, confirm they show up in the Portfolio table with live P&L.
- Manual: clear the API key, retry import, confirm the "add a key in Settings" error surfaces cleanly instead of crashing.
