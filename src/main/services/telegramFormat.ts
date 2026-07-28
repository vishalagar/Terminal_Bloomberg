import type { CallsUpdatePayload, PortfolioUpdatePayload, RegimeContext, TradeCall } from '@shared/types'

/**
 * Pure text formatters for Telegram messages — no I/O, no state. Kept separate
 * from `telegramService.ts` so message layout can be iterated on/tested without
 * touching the transport/command-dispatch logic. All Bot API messages use
 * `parse_mode: 'HTML'`; every interpolated value must go through `escapeHtml`.
 */

const TELEGRAM_MAX_MESSAGE = 4096

export function escapeHtml(input: string): string {
  return input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Split a message on line boundaries so no chunk exceeds Telegram's 4096-char limit. */
export function chunkMessage(text: string, max = TELEGRAM_MAX_MESSAGE): string[] {
  if (text.length <= max) return [text]
  const chunks: string[] = []
  let current = ''
  for (const line of text.split('\n')) {
    const candidate = current.length === 0 ? line : `${current}\n${line}`
    if (candidate.length > max) {
      if (current.length > 0) chunks.push(current)
      current = line.length > max ? line.slice(0, max) : line
    } else {
      current = candidate
    }
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

function money(value: number | null, currency: 'USD' | 'INR' | null): string {
  if (value == null) return '—'
  const symbol = currency === 'USD' ? '$' : '₹'
  return `${symbol}${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function pct(value: number | null): string {
  if (value == null) return '—'
  const sign = value >= 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}%`
}

export function formatHelp(): string {
  return [
    '<b>Commands</b>',
    '/portfolio — holdings + P&amp;L',
    '/calls [n] — current F&amp;O calls (default 10, max 25)',
    '/status — bot + calls engine status',
    '/add &lt;SYMBOL&gt; &lt;NSE|BSE|US&gt; &lt;QTY&gt; &lt;AVG_PRICE&gt; — add a holding',
    '/remove &lt;id|SYMBOL&gt; — remove a holding',
    '/help — this message'
  ].join('\n')
}

export function formatStatus(opts: {
  botUsername: string | null
  callsComputedAt: number | null
  callsStale: boolean
  callsLastError: string | null
  holdingCount: number
}): string {
  const computed = opts.callsComputedAt == null ? 'never' : new Date(opts.callsComputedAt).toLocaleString('en-IN')
  const lines = [
    `<b>Bot</b> @${escapeHtml(opts.botUsername ?? '—')}`,
    `Calls last computed: ${computed}${opts.callsStale ? ' (stale)' : ''}`,
    `Holdings tracked: ${opts.holdingCount}`
  ]
  if (opts.callsLastError) lines.push(`⚠️ ${escapeHtml(opts.callsLastError)}`)
  return lines.join('\n')
}

export function formatPortfolio(payload: PortfolioUpdatePayload): string {
  if (payload.holdings.length === 0) {
    return 'Portfolio is empty. Add one with /add &lt;SYMBOL&gt; &lt;NSE|BSE|US&gt; &lt;QTY&gt; &lt;AVG_PRICE&gt;'
  }

  const lines: string[] = ['<b>Portfolio</b>', '']
  let anyStale = false
  for (const h of payload.holdings) {
    if (h.stale) anyStale = true
    const pnlEmoji = h.unrealizedPnL == null ? '' : h.unrealizedPnL >= 0 ? '🟢' : '🔴'
    lines.push(
      `<b>${escapeHtml(h.symbol)}</b> (${h.exchange})  ${h.quantity} @ ${money(h.avgBuyPrice ?? null, h.currency)}`
    )
    lines.push(
      `  now ${money(h.currentPrice, h.currency)}  ${pnlEmoji} ${money(h.unrealizedPnL, h.currency)} (${pct(h.pnlPercent)})`
    )
  }

  lines.push('')
  for (const [currency, totals] of Object.entries(payload.totals) as ['USD' | 'INR', typeof payload.totals.USD][]) {
    if (totals.positionValue === 0 && totals.unrealizedPnL === 0) continue
    const emoji = totals.unrealizedPnL >= 0 ? '🟢' : '🔴'
    lines.push(
      `<b>${currency} total</b>: ${money(totals.positionValue, currency)}  ${emoji} ${money(totals.unrealizedPnL, currency)}`
    )
  }

  if (anyStale) lines.push('', '(some prices pending first fetch)')

  return lines.join('\n')
}

export function formatCallsList(payload: CallsUpdatePayload, limit: number): string {
  if (payload.calls.length === 0) {
    return 'No active calls right now.'
  }
  const lines: string[] = []
  if (payload.regime) lines.push(regimeLine(payload.regime), '')
  if (payload.stale) lines.push('⚠️ Calls data is stale (history fetch failing).', '')

  for (const call of payload.calls.slice(0, limit)) {
    lines.push(
      `<b>${escapeHtml(call.symbol)}</b> ${call.side} · ${call.strategy} · ${call.status}  ` +
        `entry ${money(call.entry, 'INR')} stop ${money(call.stopLoss, 'INR')} target ${money(call.target1, 'INR')}`
    )
  }
  if (payload.calls.length > limit) {
    lines.push('', `…and ${payload.calls.length - limit} more — send /calls ${Math.min(25, payload.calls.length)}`)
  }
  return lines.join('\n')
}

function regimeLine(regime: RegimeContext): string {
  const vix = regime.vixValue != null ? regime.vixValue.toFixed(1) : '—'
  const nifty = regime.niftyAboveSma200 == null ? '' : ` · NIFTY ${regime.niftyAboveSma200 ? 'above' : 'below'} 200-DMA`
  return `Regime: ${regime.trendRegime} · VIX ${regime.vixRegime} (${vix})${nifty}`
}

export function formatCallAlert(call: TradeCall, regime: RegimeContext | null): string {
  const lines = [
    `🚨 <b>NEW CALL</b> · ${call.strategy}`,
    '',
    `<b>${escapeHtml(call.symbol)}</b>  ${call.side}  ${call.status}`,
    `Entry   ${money(call.entry, 'INR')}`,
    `Stop    ${money(call.stopLoss, 'INR')}`,
    `Target  ${money(call.target1, 'INR')}${call.target2 != null ? `  ·  T2 ${money(call.target2, 'INR')}` : ''}`,
    `R:R     ${call.riskRewardRatio}   ·   Confidence ${call.confidence} (${call.confidenceScore}/10)`,
    `Live    ${money(call.currentPrice, 'INR')}`,
    '',
    `Why: ${escapeHtml(call.rationale)}`
  ]
  if (call.isProxy) {
    lines.push('', '⚠️ ORB daily proxy — not a true intraday opening-range breakout.')
  }
  if (regime) {
    lines.push('', regimeLine(regime))
  }
  lines.push('Advisory only — the app never places orders.')
  return lines.join('\n')
}
