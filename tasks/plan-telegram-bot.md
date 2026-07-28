# Plan: Telegram bot (F&O call alerts + portfolio commands)

Status: drafted, not yet implemented.

## 1. Overview / goal

Add a Telegram bot that runs inside the existing Electron main process and gives the user a phone-side window into the app: it pushes a message the moment a genuinely new F&O `TradeCall` appears (including its `rationale`), and it answers slash commands for viewing/mutating the portfolio (`/portfolio`, `/add`, `/remove`) and listing current calls (`/calls`). It talks to the Telegram Bot API over HTTPS long-polling (`getUpdates`), so no inbound port, no webhook, no separate server — the bot is alive exactly as long as the desktop app is. Access is locked to a single allowed chat ID persisted in settings; every other chat is ignored. The bot token and chat ID are entered in the existing Settings panel and stored in `settings.json` alongside `openaiApiKey` (same local-plaintext trust model as the rest of the app).

## 2. Architecture

```
app.whenReady()  (src/main/index.ts)
  ├─ registerIpc()
  ├─ startScheduler()          services/scheduler.ts    (quotes/news)
  ├─ startCallsLoop()          services/callsService.ts (F&O calls)
  └─ startTelegramBot()        services/telegramService.ts   ← NEW
                                    │
        ┌───────────────────────────┼─────────────────────────────┐
        │                           │                             │
  ALERT PATH                  COMMAND PATH                  STATUS PATH
  callsEvents.on('calls')     long-poll loop                telegramEvents
        │                           │                        .emit('status')
  diff vs telegramStore       GET /botTOKEN/getUpdates             │
    .sentCallKeys             ?offset=&timeout=25            ipc.ts broadcast
        │                           │                       'telegram:update'
  new setups only?            update.message.chat.id               │
        │                           │                        SettingsPanel.tsx
  format alert (HTML)         == settings.telegramChatId ?
        │                       yes → dispatch command
  POST /botTOKEN/sendMessage    no  → drop (log only)
        │                           │
        └──────────────► sendMessage(reply) ◄──────────────┘
                                    │
                    portfolioStore.add/remove/list/computePortfolio
                    callsService.getCurrentCalls()
                                    │
                    telegramEvents.emit('portfolio:changed')
                                    │
                    ipc.ts → resyncScheduler() + broadcastPortfolio()
```

Lifecycle mirrors `scheduler.ts` exactly: module-level `started` flag, `startTelegramBot()` / `stopTelegramBot()`, an `EventEmitter` (`telegramEvents`) that `ipc.ts` — never the service — wires to `webContents.send`. Dependency direction stays one-way (`index.ts` → services; `ipc.ts` → services), so `telegramService.ts` must **not** import `ipc.ts`; it signals side effects by emitting events that `ipc.ts` subscribes to.

Reschedule pattern is also copied from `scheduler.ts`: a self-re-arming `setTimeout` guarded by `if (started)`, plus a `powerMonitor.on('resume')` hook to kick the loop after laptop sleep (a long-poll `fetch` frozen across suspend will typically fail on wake; the backoff path handles it, `resume` just makes recovery immediate).

## 3. New / changed files

### New
| File | Purpose |
|---|---|
| `src/main/services/telegramService.ts` | Bot lifecycle (`startTelegramBot`/`stopTelegramBot`/`restartTelegramBot`), `getUpdates` long-poll loop, raw Bot API transport (`callApi`, `sendMessage`), chat-ID allowlist gate, command dispatch, `callsEvents` alert subscription + dedup, `telegramEvents` status emitter, `testTelegramConnection()`. |
| `src/main/services/telegramFormat.ts` | Pure formatters (no I/O): `formatCallAlert(call, regime)`, `formatCallsList(payload, limit)`, `formatPortfolio(payload)`, `formatHelp()`, `escapeHtml()`, `chunkMessage()`. Unit-testable, keeps the service lean — same split rationale as `calls/ta.ts` vs `callsService.ts`. |
| `src/main/store/telegramStore.ts` | `electron-store` instance `name: 'telegram'` → `telegram.json`. Bot runtime state that isn't user settings: `lastUpdateId`, `sentCallKeys`, `bootstrapped`, `pairingCode`. Mirrors `callsService.ts`'s persisted-store usage. |

### Changed
| File | Change |
|---|---|
| `src/main/store/settingsStore.ts` | Add `telegramBotToken`, `telegramChatId`, `telegramEnabled` to `SettingsSnapshot` + defaults; add `getTelegramSettings()` / `setTelegramSettings(patch)` (and thin `getTelegramToken()`/`getTelegramChatId()`/`setTelegramChatId()` used by the service). |
| `src/main/index.ts` | Import and call `startTelegramBot()` after `startCallsLoop()`; call `stopTelegramBot()` from an `app.on('before-quit')` handler so the in-flight long-poll is aborted. |
| `src/main/ipc.ts` | Register `settings:getTelegram`, `settings:setTelegram`, `telegram:status`, `telegram:test`; subscribe `telegramEvents.on('status', …)` → `broadcast('telegram:update', …)` and `telegramEvents.on('portfolio:changed', …)` → `resyncScheduler(); broadcastPortfolio()`. |
| `src/preload/index.ts` | Add a `telegram` bridge object (`getSettings`, `setSettings`, `status`, `test`, `onUpdate`) in the same `current()`/`onUpdate()` shape as `calls`. |
| `src/shared/types.ts` | Add `TelegramSettings`, `TelegramStatus`, `TelegramConnectionState` (preload + renderer both need them; must live in `@shared` per the existing project-boundary note in `ipc.ts`'s header comment). |
| `src/renderer/components/common/SettingsPanel.tsx` | New "Telegram bot" section: token input, enable toggle, CONNECT/TEST button, live status line, chat-ID / pairing-code display, UNLINK button. |
| `src/renderer/components/common/SettingsPanel.module.css` | Add `.sectionTitle`, `.statusLine`, `.statusOk` / `.statusErr`, `.codeChip`; reuse existing `.row`, `.keyRow`, `.textInput`, `.button`, `.toggle`. |
| `ARCHITECTURE.md`, `CHANGELOG.md` | Document the new service, store file, IPC channels, and the "alerts only while the app runs" limitation. |

No new npm dependency (see §5).

## 4. Settings / store schema changes

### `src/main/store/settingsStore.ts` (`settings.json`)

```ts
interface SettingsSnapshot {
  openaiApiKey: string
  /** Telegram Bot API token from @BotFather, '' when unset. */
  telegramBotToken: string
  /** The single allowed chat, as a string ('' until paired). String, not number — Telegram ids for some chat types exceed Number.MAX_SAFE_INTEGER. */
  telegramChatId: string
  /** Master on/off; the poll loop only runs when true AND a token is present. */
  telegramEnabled: boolean
}
// defaults: { openaiApiKey: '', telegramBotToken: '', telegramChatId: '', telegramEnabled: false }
```

Accessors follow the existing `getOpenAiKey`/`setOpenAiKey` shape:
```ts
export function getTelegramSettings(): TelegramSettings
export function setTelegramSettings(patch: Partial<TelegramSettings>): TelegramSettings
export function setTelegramChatId(chatId: string): void   // used by the pairing path
```

### `src/main/store/telegramStore.ts` (new `telegram.json`)

```ts
interface TelegramPersisted {
  /** Highest processed update_id; next getUpdates uses offset = lastUpdateId + 1. */
  lastUpdateId: number            // default 0
  /** Stable identity keys of calls already alerted on (see §7). Capped/pruned. */
  sentCallKeys: { key: string; at: number }[]   // default []
  /** False until the first calls snapshot has been absorbed without alerting. */
  bootstrapped: boolean           // default false
  /** 6-digit code the user must send as `/start <code>` to claim the chat. Regenerated whenever chatId is cleared. */
  pairingCode: string             // default ''
}
```

### `src/shared/types.ts` additions

```ts
export type TelegramConnectionState = 'DISABLED' | 'STARTING' | 'PAIRING' | 'CONNECTED' | 'ERROR'

export interface TelegramSettings {
  botToken: string
  chatId: string
  enabled: boolean
}

/** Push payload for `telegram:update`, and the return shape of `telegram:status`. */
export interface TelegramStatus {
  state: TelegramConnectionState
  /** Bot @username from getMe, null before a successful handshake. */
  botUsername: string | null
  chatId: string | null
  /** Code to send as `/start <code>` while state === 'PAIRING'. */
  pairingCode: string | null
  lastError: string | null
  /** Epoch ms of the last successful getUpdates round-trip. */
  lastPollAt: number | null
  /** Epoch ms of the last alert sent. */
  lastAlertAt: number | null
}
```

## 5. Telegram Bot API interaction

### Library decision: raw `fetch` — no new dependency

The app already calls a third-party HTTP+JSON API from the main process with bare `fetch` and hand-rolled error mapping (`src/main/services/aiService.ts:57-88`, plus every Yahoo call in `quotesService.ts`/`candles.ts`). Node 20 ships global `fetch` and `AbortController`. The entire surface needed here is three endpoints and one polling loop — roughly 120 lines. `node-telegram-bot-api` would add a transitive `request`-family dependency tree, another `electron-builder install-app-deps` surface, and an event abstraction that duplicates the `EventEmitter` conventions the codebase already uses. **Recommendation: raw fetch.** (`grammy` would be the pick if webhooks, inline keyboards, conversations, or file uploads were ever needed — revisit only then.)

### Endpoints used

| Endpoint | Use |
|---|---|
| `GET /bot<TOKEN>/getMe` | Handshake on start and on TEST — validates the token, yields `botUsername`. |
| `GET /bot<TOKEN>/getUpdates?offset=<lastUpdateId+1>&timeout=25&allowed_updates=["message"]` | The long poll. `timeout=25` (server holds the connection up to 25s); client `AbortController` timeout at 35s so the socket, not the server, is the fallback. |
| `POST /bot<TOKEN>/sendMessage` | Body `{ chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true }`. |

Base URL constant `https://api.telegram.org`. A single `callApi<T>(method, params)` helper wraps fetch, parses `{ ok, result, description, error_code, parameters }`, and throws `Error(description)` when `ok !== true` — same "throw a message the caller can show verbatim" convention as `aiService.ts`.

### Loop shape and cadence

Long-poll, not fixed-interval: after each `getUpdates` returns (immediately when updates exist, after ~25s when idle), persist `lastUpdateId = max(update_id)`, handle each update, then immediately re-poll via `setTimeout(…, 0)` guarded by `started`. Idle cost ≈ 2.4 requests/minute. Market hours are irrelevant here (unlike `scheduler.ts`) — the user can query the bot at any hour.

`offset` persistence matters: `getUpdates` only clears a server-side update once a later `offset` is sent, so `lastUpdateId` lives in `telegram.json`. Without it, every app restart replays up to 24h of queued commands.

### Error / backoff handling

- **Network error / 5xx / abort:** exponential backoff `2s → 4s → 8s → 16s → 32s → 60s` cap, reset to 0 on the first success. State → `ERROR` with the message, but the loop keeps retrying (offline laptop must self-heal).
- **401 Unauthorized (bad/revoked token):** terminal. Stop the loop, `state: 'ERROR'`, `lastError: 'Invalid bot token'`. Only a settings change (`restartTelegramBot()`) resumes it — retrying a bad token forever is pure noise.
- **409 Conflict:** another `getUpdates` consumer is using the same token (a second app instance, or a webhook still registered). Log clearly, back off 30s, keep retrying. The app's `requestSingleInstanceLock()` in `index.ts` already prevents the self-inflicted case.
- **429 Too Many Requests:** honour `parameters.retry_after` seconds exactly before the next call.
- **`sendMessage` failures never throw into the caller** — they're caught, logged, and surfaced via `telegramEvents` status. A failed alert must not break the calls poll loop, and a failed reply must not kill the update loop.
- **Message limits:** 4096 chars per message → `chunkMessage()` splits on line boundaries. Burst limit ~30 msg/s → alerts are sent sequentially with a ~350ms gap and capped (see §7).

## 6. Command spec

All commands are case-insensitive on the command word, whitespace-split on args, and ignore a trailing `@botusername` suffix (Telegram appends it in groups). Unknown command → the `/help` text. Replies use HTML parse mode; all interpolated values pass through `escapeHtml()`.

| Command | Args | Behaviour |
|---|---|---|
| `/start <code>` | 6-digit pairing code | Only accepted while `telegramChatId` is `''`. On match: persist the sender's `chat.id`, reply `✅ Paired. This chat now receives F&O call alerts. Send /help for commands.` On mismatch: reply nothing (silent), log. |
| `/help` | — | Lists every command with its exact arg format. |
| `/status` | — | Bot uptime, `computedAt` of the last calls compute, `stale` flag, `lastError`, number of tracked holdings. |
| `/portfolio` | — | `portfolioStore.computePortfolio(cache.getQuotes())`; renders per-holding lines + per-currency totals. |
| `/calls [n]` | optional count, default 10, max 25 | `getCurrentCalls()` from `callsService`; renders the already-sorted list (top N), plus the regime line. |
| `/add <SYMBOL> <NSE\|BSE\|US> <QTY> <AVG_PRICE>` | 4 required | `portfolioStore.add({ symbol, exchange, quantity, avgBuyPrice })`. |
| `/remove <id \| SYMBOL>` | 1 required | Resolves a symbol to holdings; see below. |

### `/add` details
Example: `/add RELIANCE NSE 10 2500`. Arity is checked first (`args.length !== 4` → usage string). `exchange` is upper-cased and validated against `'NSE' | 'BSE' | 'US'` (the `Exchange` union in `src/shared/types.ts:11`). `quantity` and `avgBuyPrice` go through `Number()` + `Number.isFinite`. Everything else — positive quantity, the avg/amount derivation — is left to `portfolioStore.validateAndDerive`, and its thrown `Error.message` becomes the reply verbatim. This is deliberate: it's the same contract the renderer already relies on (`AddStockModal` displays thrown messages verbatim), so validation logic is never duplicated or allowed to drift.

Note `avgBuyPrice` is **required** in the bot syntax even though `AddHoldingInput` treats it as optional: `validateAndDerive` demands `avgBuyPrice` **or** `amountInvested`, and the bot doesn't expose the latter. Success reply:
`✅ Added <b>RELIANCE</b> (NSE) — 10 @ ₹2500.00`
`id: <code>1753…-a3f9</code>`

### `/remove` details
`portfolioStore.remove(id)` only accepts an id, so the bot resolves first:
- Arg matches a holding `id` exactly → remove it.
- Otherwise upper-case and match `holding.symbol`:
  - exactly one match → remove, reply `🗑 Removed <b>RELIANCE</b> (NSE) — 10 @ ₹2500.00`
  - multiple matches → **do not guess**; reply with each candidate's id, quantity and price and ask the user to re-send with an id.
  - none → `No holding matching "XYZ". Send /portfolio to see ids.`

### Post-mutation side effects
After a successful `/add` or `/remove`, the service emits `telegramEvents.emit('portfolio:changed')`. `ipc.ts` subscribes and calls its existing private `resyncScheduler()` + `broadcastPortfolio()`. **This wiring is not optional**: `ipc.ts` performs both after every renderer-side mutation, and skipping them means a bot-added symbol is never polled for quotes (permanently null P&L) and the open desktop UI silently shows a stale portfolio. Routing it through an event rather than importing `ipc.ts` into the service avoids a require cycle (`ipc.ts` already imports the service to wire the emitter).

### Reply conventions
- Success prefix `✅` / `🗑`; failure prefix `⚠️` followed by the thrown message verbatim, then the usage line.
- Usage line format: `Usage: /add <SYMBOL> <NSE|BSE|US> <QTY> <AVG_PRICE>`
- Money: `₹` for NSE/BSE, `$` for US, 2 decimals; P&L signed with `+`/`−` and `🟢`/`🔴`.
- Every command runs inside a try/catch; an unexpected throw replies `⚠️ <message>` rather than dying.
- `/portfolio` uses `cache.getQuotes()` (no network round-trip). A holding added seconds earlier has no cached quote yet, so `computePortfolio` returns nulls with `stale: true` — render those as `—` plus a footer note `(prices pending first fetch)` rather than looking broken.

## 7. Alert spec

### The dedup key — the critical detail

`TradeCall.id` **cannot** be used as the dedup key. `src/main/calls/strategies/shared.ts`:

```ts
export function callId(strategy: string, yahooSymbol: string, generatedAt: number): string {
  return `${strategy}-${yahooSymbol}-${generatedAt}`
}
```

`generatedAt` is the compute timestamp (`now`, stamped fresh every recompute), so a call that has existed unchanged for three days gets a brand-new `id` every 5 minutes. Deduping on `id` would alert on *every* poll — precisely the behaviour requirement 1 rules out.

Use a derived **stable identity key** instead:

```
key = `${call.strategy}|${call.yahooSymbol}|${call.side}|${call.entry.toFixed(2)}`
```

`entry` is the frozen daily close of the session that satisfied the entry condition, already rounded via `round2`, and it stays constant while a setup persists across recomputes. A genuinely new setup on the same symbol+strategy necessarily has a different entry (a different session's close), so it produces a new key and does alert. Deliberately excluded: `status` (requirement 1 — no alerts on WATCH→ACTIVE→TRIGGERED transitions), `currentPrice`, `confidence`, `generatedAt` (all move every poll).

### Flow

```
callsEvents.on('calls', (payload: CallsUpdatePayload) => { … })
```
1. Bail if `!enabled || !chatId || payload.calls.length === 0`.
2. Bail if `payload.stale` — a stale snapshot means the history fetch failed; don't alert off possibly-day-old data.
3. Compute keys for every call; diff against `telegramStore.sentCallKeys`.
4. **Cold start:** if `bootstrapped === false`, record every current key *without sending anything*, set `bootstrapped = true`, and return. Necessary because `startCallsLoop()` re-emits the persisted last-good snapshot immediately on every launch — without this guard, the first-ever run blasts ~30 messages, and any run after `telegram.json` is deleted does the same.
5. For each new key (in the already-sorted order of `payload.calls`), send an alert, ~350ms apart. Cap at **5 messages per cycle**; if more, send the top 5 and one summary line (`…and 7 more new calls — send /calls to see them`). Record all new keys as sent regardless, so the overflow doesn't re-fire next cycle.
6. Persist `sentCallKeys` after the batch; prune entries older than 30 days and hard-cap the array at 500 (FIFO). The store is written once per cycle, not once per call.

### Message format

```
🚨 NEW CALL · EMA_TREND

RELIANCE (NSE)  LONG  ACTIVE
Entry   ₹2,512.40
Stop    ₹2,455.10   (−2.28%)
Target  ₹2,640.00   ·  T2 ₹2,720.00
R:R     2.2   ·   Confidence HIGH (8/10)
Live    ₹2,518.05

Why: EMA(20) crossed above EMA(50) with ADX 27.4 ≥ 22; …

Regime: TRENDING · VIX NORMAL (13.8) · NIFTY above 200-DMA
Advisory only — the app never places orders.
```

Fields map to `TradeCall` (`src/shared/types.ts`, around line 253): `displayName`+`symbol`, `strategy`, `side`, `status`, `entry`, `stopLoss`, `target1`, `target2` (omit the `· T2` segment when null), `riskRewardRatio`, `confidence`+`confidenceScore`, `currentPrice` (render `—` when null), and **`rationale`** verbatim after `Why:`. When `isProxy === true`, append a line `⚠️ ORB daily proxy — not a true intraday opening-range breakout.` Regime footer comes from `payload.regime` (`trendRegime`, `vixRegime`, `vixValue`, `niftyAboveSma200`, and `gatedOff` when non-empty). All text through `escapeHtml()`; `<b>` used for the header and symbol line.

## 8. Security / access control

- **Allowlist:** the very first thing the update handler does is `String(update.message?.chat?.id) !== getTelegramChatId()` → drop. No reply, no error, no rate-limit feedback — a silent drop reveals nothing about whether the bot exists for that user. Log locally as `[telegram] ignored message from chat <id>` so the user can diagnose a mis-pairing. Compare as **strings** (chat ids for channels/supergroups can exceed `Number.MAX_SAFE_INTEGER`).
- **Pairing:** while `telegramChatId === ''` the bot is in `PAIRING` state and accepts exactly one command, `/start <code>`, where `<code>` is a 6-digit value generated into `telegram.json` and displayed in the Settings panel. Only an exact match claims the chat; anything else is dropped silently. This closes the obvious hole in "claim the first chat that messages us" — anyone who guesses or scrapes the bot's username during the window would otherwise own the bot. Once paired, `/start` is a no-op.
- **Unlink:** the Settings panel's UNLINK button clears `telegramChatId`, regenerates `pairingCode`, and restarts the loop back into `PAIRING`.
- **Token storage:** `settings.json` in `app.getPath('userData')`, plaintext — identical to `openaiApiKey` today. Never in the repo, never in a `.env`, never logged (redact to `…<token.slice(-4)>` in any log line). It is entered only via the Settings panel. Worth stating in `ARCHITECTURE.md` that this matches the app-wide local-JSON trust model and that a leaked token lets an attacker read the *bot*'s updates, not the machine.
- **Command surface is intentionally narrow:** no `/edit`, no arbitrary symbol fetch, no shell/file access. Every argument is parsed into a typed shape before it reaches `portfolioStore`; nothing is interpolated into a URL or a query.
- **Group chats:** if the paired chat is a group, everyone in it has full control. Note this in the Settings hint text ("pair a private chat, not a group").

## 9. Settings UI changes (`SettingsPanel.tsx`)

Add a Telegram block below the existing OpenAI-key row, reusing `.row` / `.label` / `.labelTitle` / `.labelHint` / `.keyRow` / `.textInput` / `.button` / `.toggle` from `SettingsPanel.module.css`:

1. **Bot token** — `<input type="password" placeholder="123456789:AA…">` + SAVE button. Loaded on mount via `window.api.telegram.getSettings()`; saved via `setSettings({ botToken })`, which restarts the loop in main.
2. **Enable Telegram bot** — a `role="switch"` toggle identical to the launch-at-login one; writes `setSettings({ enabled })`. Disabled while the token is empty.
3. **Status line** — driven by a `TelegramStatus` pulled on mount (`telegram.status()`) and kept live via `telegram.onUpdate()` (same `useEffect` + unsubscribe pattern the renderer stores already use for `calls:update`). Renders:
   - `DISABLED` → "Bot is off"
   - `STARTING` → "Connecting…"
   - `PAIRING` → "Send `/start 481920` to @yourbot from the phone you want alerts on" with the code in a `.codeChip`
   - `CONNECTED` → "Connected as @yourbot · chat 1234567 · last poll 3s ago" + UNLINK button
   - `ERROR` → `lastError` verbatim in `.statusErr`
4. **TEST** button — `telegram.test()` → main calls `getMe` and, if a chat is paired, sends "✅ Test message from Terminal." Result shown inline (`SENT` / the error), matching the transient `keySaved` pattern already used for the OpenAI key.

Local component state: `telegramToken`, `telegramSaved`, `status`, `testing`. No new zustand store is warranted — this is panel-local, like `autoLaunch`.

## 10. Open risks / edge cases

- **App closed ⇒ no bot ⇒ missed alerts.** Accepted per requirement 4. Worth a one-line hint under the toggle ("Alerts only arrive while Terminal is running") and a mention in `ARCHITECTURE.md`. Partial mitigation already exists for free: the app is a tray app with launch-at-login.
- **Missed alerts are silently dropped, not queued.** A call that first appears while the app is closed and is *still* present at next launch will not alert, because the cold-start path records keys without sending. Alerting on it later would be worse (stale entry price). Documented behaviour, not a bug.
- **Invalid/revoked token** → 401 → terminal stop with a visible error in Settings. The user must re-save the token to retry.
- **409 Conflict** if the same token is polled elsewhere (an old script, a registered webhook). Detectable only via the error text — surface it verbatim; consider a one-time `deleteWebhook` call on start to clear the common case.
- **Network offline / captive portal** → backoff loop, `ERROR` state, self-heals. Backoff must be capped or a long offline stretch produces a request storm on reconnect.
- **Sleep/resume** freezes the in-flight long poll; the `powerMonitor.on('resume')` hook forces an immediate re-poll, mirroring `scheduler.ts`.
- **`telegram.json` deleted / userData wiped** → `bootstrapped` resets → the next calls emit is absorbed silently (correct), but `lastUpdateId` also resets to 0, so up to 24h of queued commands replay at once. Mitigation: on a `bootstrapped === false` start, do one `getUpdates` with `offset = -1` to fast-forward to the latest update before entering the normal loop.
- **Dedup key collision:** two different setups on the same symbol+strategy+side with an identical entry to the paisa would be treated as one. Practically impossible (same frozen close) and the failure mode is a missed alert, not a spam burst.
- **Rationale length:** `rationale` is short today, but a future strategy could blow past 4096 chars. `chunkMessage()` handles it; truncating the rationale at ~1200 chars with `…` is also acceptable.
- **HTML injection into messages:** `displayName` and `rationale` are app-generated, but escape everything anyway — an unescaped `<` makes Telegram reject the whole message with a 400.
- **Unhandled rejections:** every `void`-ed async entry point (`pollUpdates`, the `callsEvents` handler) needs its own try/catch; an unhandled rejection in the main process is a real crash risk for a tray app that never restarts.
- **`callsEvents` fires even on failure** (`refreshCalls` emits regardless of success), so the `stale`/empty guards in §7 step 2 are load-bearing.

## 11. Suggested implementation order

**Phase 1 — Storage + types (no behaviour).** Extend `settingsStore.ts`; add `telegramStore.ts`; add the three types to `src/shared/types.ts`. `npm run typecheck` stays green.

**Phase 2 — Transport + handshake.** `telegramService.ts` with `callApi`, `sendMessage`, `getMe`, `start/stop/restart`, `telegramEvents`, and the status object — but *no* update loop yet. Wire `startTelegramBot()` into `index.ts`. Verify a hardcoded-chat `sendMessage` lands on the phone.

**Phase 3 — IPC + Settings UI.** The four channels in `ipc.ts`, the preload bridge, and the `SettingsPanel.tsx` section. At this point the token can be entered, TEST works, and status is visible — everything after this is debuggable from the UI instead of from logs.

**Phase 4 — Long-poll loop + pairing + allowlist.** `getUpdates` with persisted offset, backoff, the 401/409/429 branches, the pairing-code claim, and the silent drop for unauthorized chats. Only command implemented: `/start`, `/help`.

**Phase 5 — Read commands.** `telegramFormat.ts` (`formatPortfolio`, `formatCallsList`, `formatHelp`, `escapeHtml`, `chunkMessage`) + `/portfolio`, `/calls`, `/status`. Read-only, so it's safe to iterate on formatting.

**Phase 6 — Write commands.** `/add`, `/remove`, arg parsing, verbatim error passthrough, and the `portfolio:changed` → `resyncScheduler()` + `broadcastPortfolio()` wiring in `ipc.ts`. Verify from the phone that a `/add` makes the symbol appear in the open desktop UI *and* start getting quotes.

**Phase 7 — Alerts.** `callsEvents` subscription, the stable dedup key, `bootstrapped` cold-start absorption, `formatCallAlert`, batching/caps, pruning. Test by temporarily clearing `sentCallKeys` (with `bootstrapped: true`) and forcing a `calls:refreshNow`.

**Phase 8 — Docs.** `ARCHITECTURE.md` (new service + store file + IPC contract), `CHANGELOG.md`, and the accepted "app must be running" limitation.
