import type { Exchange, SymbolSearchResult } from '@shared/types'
import { symbolFor } from './quotesService'

/**
 * Symbol/company-name search, backing the renderer's autocomplete (added
 * post-launch per user report: "I don't know if the symbol is correct").
 * Uses Yahoo's public search endpoint, same request style (browser UA) as
 * `quotesService.ts`/`newsService.ts`. Verified against the real endpoint
 * during investigation — `quotes[]` entries carry `exchange` short codes
 * that are NOT the same as `quotesService.ts`'s `.NS`/`.BO` yahooSymbol
 * suffixes: `"NSI"` for NSE, `"BSE"` for BSE, and a handful of distinct
 * codes for US exchanges (confirmed live: `NMS` Nasdaq, `NYQ` NYSE; also
 * mapping the other well-known Yahoo US venue codes). Everything else
 * (other countries, instrument types besides equities/ETFs) is dropped —
 * this app only supports US/NSE/BSE equities and ETFs.
 *
 * Bug fix: BATS/Cboe-listed ETFs (e.g. `WQTM`) were silently dropped —
 * Yahoo's real code for that venue is `BTS`, not `BATS` as originally
 * (incorrectly) assumed. Confirmed live against the search endpoint.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const US_EXCHANGE_CODES = new Set(['NMS', 'NYQ', 'NGM', 'NCM', 'ASE', 'PCX', 'BTS', 'PNK'])

interface YahooSearchQuote {
  symbol: string
  shortname?: string
  longname?: string
  exchange?: string
  quoteType?: string
}

function exchangeFor(yahooExchangeCode: string | undefined): Exchange | null {
  if (yahooExchangeCode === 'NSI') return 'NSE'
  if (yahooExchangeCode === 'BSE') return 'BSE'
  if (yahooExchangeCode && US_EXCHANGE_CODES.has(yahooExchangeCode)) return 'US'
  return null
}

/** Never throws — an autocomplete lookup failing should just show "no results", not surface an error. */
export async function searchSymbols(query: string): Promise<SymbolSearchResult[]> {
  const q = query.trim()
  if (q.length < 2) return []

  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      q
    )}&quotesCount=10&newsCount=0`
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } })
    if (!res.ok) return []
    const json = await res.json()
    const quotes = (json?.quotes ?? []) as YahooSearchQuote[]

    const results: SymbolSearchResult[] = []
    for (const quote of quotes) {
      if (quote.quoteType !== 'EQUITY' && quote.quoteType !== 'ETF') continue
      const exchange = exchangeFor(quote.exchange)
      if (!exchange) continue
      results.push({
        symbol: symbolFor(quote.symbol),
        name: quote.shortname ?? quote.longname ?? symbolFor(quote.symbol),
        exchange
      })
    }
    return results
  } catch {
    return []
  }
}
