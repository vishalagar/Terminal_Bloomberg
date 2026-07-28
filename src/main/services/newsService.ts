import Parser from 'rss-parser'
import type { NewsItem } from '@shared/types'

/**
 * RSS news fetching. Every feed below was fetched and parsed for real
 * during the Phase B build (2026-07-21) — see PROGRESS.md for the full
 * verify log. Two swaps from the original ARCHITECTURE.md plan:
 *  - CNBC: the `search.cnbc.com/.../view.xml` RSS URL TLS-handshake-fails
 *    from this network; `cnbc.com/id/10000664/device/rss/rss.html`
 *    (their older per-section feed format) works and returns fresh items.
 *  - Moneycontrol: every `moneycontrol.com/rss/*.xml` feed tried (business,
 *    marketreports, latestnews, buzzingstocks, marketedge, ...) parses fine
 *    but every single one is frozen at 23 Apr 2024 — dead server-side, not
 *    a fetch problem. Dropped. Business Standard's markets feed was
 *    re-verified fresh (items from today) and used in its place.
 *
 * Fetching is done with our own `fetch` + a browser User-Agent and passed
 * to `rss-parser`'s `parseString` rather than calling `parser.parseURL`
 * directly — `parseURL`'s bare request got a 403 from Business Standard's
 * (and a few other) CDNs where an explicit browser UA succeeded, so keeping
 * fetch/parse decoupled is both more robust and consistent with
 * quotesService's own request handling.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const ITEMS_PER_FEED = 20

interface FeedSource {
  name: string
  url: string
  region: NewsItem['region']
}

const FEEDS: FeedSource[] = [
  { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories', region: 'US' },
  { name: 'CNBC', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html', region: 'US' },
  {
    name: 'Economic Times',
    url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
    region: 'IN'
  },
  { name: 'Livemint', url: 'https://www.livemint.com/rss/markets', region: 'IN' },
  { name: 'Business Standard', url: 'https://www.business-standard.com/rss/markets-106.rss', region: 'IN' }
]

const parser = new Parser()

const FEED_TIMEOUT_MS = 10_000

async function fetchFeed(source: FeedSource): Promise<NewsItem[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(source.url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml, */*'
      },
      signal: controller.signal
    })
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    throw new Error(`${source.name} HTTP ${res.status}`)
  }
  const xml = await res.text()
  const feed = await parser.parseString(xml)

  return feed.items.slice(0, ITEMS_PER_FEED).reduce<NewsItem[]>((acc, item) => {
    const link = item.link ?? item.guid
    if (!link || !item.title) return acc
    const dateSource = item.isoDate ?? item.pubDate
    const parsed = dateSource ? new Date(dateSource).getTime() : NaN
    acc.push({
      title: item.title.trim(),
      link,
      source: source.name,
      pubDate: Number.isFinite(parsed) ? parsed : Date.now(),
      region: source.region
    })
    return acc
  }, [])
}

/**
 * Yahoo's per-symbol headline feed — distinct from the 5 general-market
 * feeds above, and the only source that lets a news item be tagged with an
 * exact symbol instead of guessed via keyword match. Verified live: returns
 * real, symbol-relevant items for AAPL/TSLA/TCS.NS/INFY.NS/SBIN.NS; empty
 * channel for some NSE tickers (e.g. RELIANCE.NS) — Yahoo's per-symbol
 * coverage for Indian tickers is inconsistent, so this is best-effort and
 * `NewsFeed.tsx`'s keyword-match fallback still covers symbols it misses.
 */
async function fetchSymbolFeed(yahooSymbol: string): Promise<NewsItem[]> {
  const bare = yahooSymbol.replace(/\.(NS|BO)$/, '')
  const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(bare)}&region=US&lang=en-US`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml, */*'
      },
      signal: controller.signal
    })
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    throw new Error(`Yahoo symbol feed HTTP ${res.status} for ${bare}`)
  }
  const xml = await res.text()
  const feed = await parser.parseString(xml)

  return feed.items.slice(0, ITEMS_PER_FEED).reduce<NewsItem[]>((acc, item) => {
    const link = item.link ?? item.guid
    if (!link || !item.title) return acc
    const dateSource = item.isoDate ?? item.pubDate
    const parsed = dateSource ? new Date(dateSource).getTime() : NaN
    acc.push({
      title: item.title.trim(),
      link,
      source: 'Yahoo Finance',
      pubDate: Number.isFinite(parsed) ? parsed : Date.now(),
      region: yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') ? 'IN' : 'US',
      symbol: bare
    })
    return acc
  }, [])
}

export interface FetchNewsResult {
  items: NewsItem[]
  errors: string[]
}

export async function fetchNews(trackedSymbols: string[] = []): Promise<FetchNewsResult> {
  const errors: string[] = []
  const [generalSettled, symbolSettled] = await Promise.all([
    Promise.allSettled(FEEDS.map(fetchFeed)),
    Promise.allSettled(trackedSymbols.map(fetchSymbolFeed))
  ])

  const all: NewsItem[] = []
  // Symbol-tagged items go first so a link shared with a general-feed item
  // keeps its exact `symbol` tag through the dedupe below.
  symbolSettled.forEach((result) => {
    if (result.status === 'fulfilled') all.push(...result.value)
  })
  // Per-symbol feed failures/empties are expected and silent — never surfaced
  // as errors, since the general feeds + keyword fallback already cover it.
  generalSettled.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      all.push(...result.value)
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
      errors.push(`${FEEDS[i].name}: ${reason}`)
    }
  })

  const seen = new Set<string>()
  const deduped = all.filter((item) => {
    if (seen.has(item.link)) return false
    seen.add(item.link)
    return true
  })
  deduped.sort((a, b) => b.pubDate - a.pubDate)

  return { items: deduped, errors }
}
