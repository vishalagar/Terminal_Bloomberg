/**
 * The F&O instrument universe the Calls engine scans. Indian instruments only:
 * NIFTY + BANKNIFTY indices, plus the most liquid/popular F&O single stocks.
 *
 * These are all NSE-traded and F&O-eligible. `yahooSymbol` is what the v8
 * chart endpoint expects (indices carry a `^` prefix, stocks a `.NS` suffix).
 * `sector` is used only for display grouping / concentration hints — it is not
 * an official NSE sector index membership.
 *
 * The list is intentionally curated (not the full ~180-name F&O list) to keep
 * per-cycle fetch volume sane and the signal set readable. Add a line here to
 * extend it — nothing else needs editing.
 */

export type InstrumentType = 'INDEX' | 'STOCK'

export interface FnoInstrument {
  /** Bare NSE symbol, e.g. `RELIANCE`, `NIFTY`. */
  symbol: string
  /** Symbol as sent to Yahoo's chart endpoint, e.g. `RELIANCE.NS`, `^NSEI`. */
  yahooSymbol: string
  /** Human-friendly name for the calls table. */
  displayName: string
  type: InstrumentType
  sector: string
}

const index = (symbol: string, yahooSymbol: string, displayName: string): FnoInstrument => ({
  symbol,
  yahooSymbol,
  displayName,
  type: 'INDEX',
  sector: 'Index'
})

const stock = (symbol: string, displayName: string, sector: string): FnoInstrument => ({
  symbol,
  yahooSymbol: `${symbol}.NS`,
  displayName,
  type: 'STOCK',
  sector
})

/** Yahoo symbol for the NIFTY 50 index — the regime engine's reference index. */
export const NIFTY_YAHOO = '^NSEI'
/** Yahoo symbol for India VIX. */
export const INDIA_VIX_YAHOO = '^INDIAVIX'

export const FNO_UNIVERSE: FnoInstrument[] = [
  // --- Indices (the plan's S1/S3 core instruments) ---
  index('NIFTY', '^NSEI', 'NIFTY 50'),
  index('BANKNIFTY', '^NSEBANK', 'NIFTY Bank'),

  // --- Popular F&O single stocks (S2/S3 applied per-name) ---
  stock('RELIANCE', 'Reliance Industries', 'Energy'),
  stock('HDFCBANK', 'HDFC Bank', 'Banking'),
  stock('ICICIBANK', 'ICICI Bank', 'Banking'),
  stock('SBIN', 'State Bank of India', 'Banking'),
  stock('AXISBANK', 'Axis Bank', 'Banking'),
  stock('KOTAKBANK', 'Kotak Mahindra Bank', 'Banking'),
  stock('TCS', 'Tata Consultancy Svcs', 'IT'),
  stock('INFY', 'Infosys', 'IT'),
  stock('HCLTECH', 'HCL Technologies', 'IT'),
  stock('WIPRO', 'Wipro', 'IT'),
  stock('BHARTIARTL', 'Bharti Airtel', 'Telecom'),
  stock('ITC', 'ITC', 'FMCG'),
  stock('HINDUNILVR', 'Hindustan Unilever', 'FMCG'),
  stock('LT', 'Larsen & Toubro', 'Infrastructure'),
  stock('BAJFINANCE', 'Bajaj Finance', 'NBFC'),
  stock('BAJAJFINSV', 'Bajaj Finserv', 'NBFC'),
  stock('MARUTI', 'Maruti Suzuki', 'Auto'),
  stock('TATAMOTORS', 'Tata Motors', 'Auto'),
  stock('M&M', 'Mahindra & Mahindra', 'Auto'),
  stock('TATASTEEL', 'Tata Steel', 'Metals'),
  stock('JSWSTEEL', 'JSW Steel', 'Metals'),
  stock('HINDALCO', 'Hindalco Industries', 'Metals'),
  stock('ADANIENT', 'Adani Enterprises', 'Conglomerate'),
  stock('ADANIPORTS', 'Adani Ports & SEZ', 'Infrastructure'),
  stock('SUNPHARMA', 'Sun Pharmaceutical', 'Pharma'),
  stock('CIPLA', 'Cipla', 'Pharma'),
  stock('DRREDDY', "Dr. Reddy's Labs", 'Pharma'),
  stock('TITAN', 'Titan Company', 'Consumer'),
  stock('ASIANPAINT', 'Asian Paints', 'Consumer'),
  stock('ULTRACEMCO', 'UltraTech Cement', 'Cement'),
  stock('POWERGRID', 'Power Grid Corp', 'Power'),
  stock('NTPC', 'NTPC', 'Power'),
  stock('ONGC', 'Oil & Natural Gas', 'Energy')
]

/** Every Yahoo symbol the engine needs to fetch, including the regime references. */
export function allYahooSymbols(): string[] {
  const set = new Set<string>([INDIA_VIX_YAHOO])
  for (const inst of FNO_UNIVERSE) set.add(inst.yahooSymbol)
  // NIFTY is already in the universe as an index, but guard in case it's removed.
  set.add(NIFTY_YAHOO)
  return Array.from(set)
}
