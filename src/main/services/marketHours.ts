import type { Exchange, MarketPhase, MarketSession } from '@shared/types'

/**
 * US/India market session state machine. Uses `Intl.DateTimeFormat` with an
 * explicit `timeZone` so the host machine's local timezone is irrelevant and
 * US Daylight Saving is handled automatically (the ICU tz database, not
 * manual offset math, decides whether it's EST or EDT on any given day).
 * India has no DST so `Asia/Kolkata` needs no such handling.
 */

const US_TZ = 'America/New_York'
const IN_TZ = 'Asia/Kolkata'

// US ET, minutes since midnight.
const US_PRE_START = 4 * 60 // 04:00
const US_REGULAR_START = 9 * 60 + 30 // 09:30
const US_REGULAR_END = 16 * 60 // 16:00
const US_POST_END = 20 * 60 // 20:00

// India IST, minutes since midnight.
const IN_PRE_START = 9 * 60 // 09:00
const IN_REGULAR_START = 9 * 60 + 15 // 09:15
const IN_REGULAR_END = 15 * 60 + 30 // 15:30

interface TzParts {
  hour: number
  minute: number
  weekday: string
}

function partsFor(timeZone: string, date: Date): TzParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short'
  }).formatToParts(date)
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '0'
  // Midnight can format as "24" under hour12:false in some ICU versions.
  const hour = parseInt(get('hour'), 10) % 24
  const minute = parseInt(get('minute'), 10)
  const weekday = get('weekday')
  return { hour, minute, weekday }
}

function isWeekend(weekday: string): boolean {
  return weekday === 'Sat' || weekday === 'Sun'
}

function minutesSinceMidnight(parts: TzParts): number {
  return parts.hour * 60 + parts.minute
}

function usPhase(date: Date): MarketPhase {
  const parts = partsFor(US_TZ, date)
  if (isWeekend(parts.weekday)) return 'CLOSED'
  const m = minutesSinceMidnight(parts)
  if (m >= US_PRE_START && m < US_REGULAR_START) return 'PRE'
  if (m >= US_REGULAR_START && m < US_REGULAR_END) return 'REGULAR'
  if (m >= US_REGULAR_END && m < US_POST_END) return 'POST'
  return 'CLOSED'
}

function inPhase(date: Date): MarketPhase {
  const parts = partsFor(IN_TZ, date)
  if (isWeekend(parts.weekday)) return 'CLOSED'
  const m = minutesSinceMidnight(parts)
  if (m >= IN_PRE_START && m < IN_REGULAR_START) return 'PRE'
  if (m >= IN_REGULAR_START && m < IN_REGULAR_END) return 'REGULAR'
  return 'CLOSED'
}

function localTimeString(timeZone: string, date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  }).format(date)
}

/** Current session state for both markets. Called on a timer by the scheduler. */
export function getMarketSessions(now: Date = new Date()): { US: MarketSession; IN: MarketSession } {
  return {
    US: { market: 'US', phase: usPhase(now), localTime: localTimeString(US_TZ, now), timezone: US_TZ },
    IN: { market: 'IN', phase: inPhase(now), localTime: localTimeString(IN_TZ, now), timezone: IN_TZ }
  }
}

/** Session phase for a single symbol's home exchange. */
export function phaseForExchange(exchange: Exchange, now: Date = new Date()): MarketPhase {
  return exchange === 'US' ? usPhase(now) : inPhase(now)
}

const PHASE_RANK: Record<MarketPhase, number> = { REGULAR: 3, PRE: 2, POST: 2, CLOSED: 0 }

/**
 * The more "active" of the two sessions — a watchlist mixing US + India
 * symbols should poll at whichever cadence the busier market calls for.
 */
export function mostActivePhase(sessions: { US: MarketSession; IN: MarketSession }): MarketPhase {
  return PHASE_RANK[sessions.US.phase] >= PHASE_RANK[sessions.IN.phase] ? sessions.US.phase : sessions.IN.phase
}
