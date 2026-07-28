import type { Exchange, ParsedHolding } from '@shared/types'
import { getOpenAiKey } from '../store/settingsStore'

/**
 * Parses a portfolio screenshot into holdings via OpenAI's vision API
 * (`gpt-4o-mini`). Unlike `symbolsService.searchSymbols`'s "never throws"
 * autocomplete pattern, this throws on real, actionable failures (missing
 * key, API/network errors) — `ImportScreenshotModal` displays thrown
 * `Error` messages verbatim, same as `AddStockModal` already does for
 * portfolio validation errors.
 */

const EXCHANGES: ReadonlySet<Exchange> = new Set(['US', 'NSE', 'BSE'])

const SYSTEM_PROMPT = `You extract stock/ETF holdings from a screenshot of a brokerage or portfolio app.
Return ONLY a JSON object of the form:
{"holdings":[{"symbol":"AAPL","exchange":"US","quantity":10,"avgBuyPrice":150.25}]}

Rules:
- "symbol" is the ticker as it would be searched (e.g. "AAPL", "RELIANCE", "VGT"), not the company name.
- "exchange" is one of "US", "NSE", "BSE" — infer from currency/context; default to "US" if unsure.
- "quantity" is the number of shares/units held (required, positive number).
- "avgBuyPrice" is the average cost per share if visible, omit the field if not shown.
- Omit any row you can't confidently read. If nothing readable is found, return {"holdings":[]}.
- Do not include any text outside the JSON object.`

interface RawParsedHolding {
  symbol?: unknown
  exchange?: unknown
  quantity?: unknown
  avgBuyPrice?: unknown
}

function toHolding(raw: RawParsedHolding): ParsedHolding | null {
  const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim().toUpperCase() : ''
  if (!symbol) return null

  const exchange = EXCHANGES.has(raw.exchange as Exchange) ? (raw.exchange as Exchange) : 'US'

  const quantity = typeof raw.quantity === 'number' ? raw.quantity : Number(raw.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0) return null

  const avgBuyPriceRaw = typeof raw.avgBuyPrice === 'number' ? raw.avgBuyPrice : Number(raw.avgBuyPrice)
  const avgBuyPrice = Number.isFinite(avgBuyPriceRaw) && avgBuyPriceRaw > 0 ? avgBuyPriceRaw : undefined

  return { symbol, exchange, quantity, avgBuyPrice }
}

export async function parsePortfolioScreenshot(imageDataUrl: string): Promise<ParsedHolding[]> {
  const apiKey = getOpenAiKey()
  if (!apiKey) {
    throw new Error('Add your OpenAI API key in Settings first.')
  }

  let res: Response
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Extract the holdings from this screenshot.' },
              { type: 'image_url', image_url: { url: imageDataUrl } }
            ]
          }
        ]
      })
    })
  } catch (err) {
    throw new Error(`Could not reach OpenAI: ${err instanceof Error ? err.message : String(err)}`)
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const message = body?.error?.message ?? `OpenAI request failed (${res.status})`
    throw new Error(message)
  }

  const json = await res.json()
  const content = json?.choices?.[0]?.message?.content
  if (typeof content !== 'string') {
    throw new Error('OpenAI returned an unexpected response.')
  }

  let parsed: { holdings?: RawParsedHolding[] }
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('Could not parse the screenshot — try a clearer image.')
  }

  const rows = Array.isArray(parsed.holdings) ? parsed.holdings : []
  return rows.map(toHolding).filter((h): h is ParsedHolding => h !== null)
}
