import type { Candle, VenueId } from './types'

export interface Timeframe {
  code: string
  label: string
  seconds: number
}

// One registry shared by the API, subscriptions, the timeframe dropdown and the chart engine.
export const TIMEFRAMES: Timeframe[] = [
  { code: '1s', label: '1s', seconds: 1 },
  { code: '2s', label: '2s', seconds: 2 },
  { code: '5s', label: '5s', seconds: 5 },
  { code: '10s', label: '10s', seconds: 10 },
  { code: '15s', label: '15s', seconds: 15 },
  { code: '30s', label: '30s', seconds: 30 },
  { code: '1m', label: '1m', seconds: 60 },
  { code: '2m', label: '2m', seconds: 120 },
  { code: '3m', label: '3m', seconds: 180 },
  { code: '4m', label: '4m', seconds: 240 },
  { code: '5m', label: '5m', seconds: 300 },
  { code: '10m', label: '10m', seconds: 600 },
  { code: '15m', label: '15m', seconds: 900 },
  { code: '20m', label: '20m', seconds: 1200 },
  { code: '30m', label: '30m', seconds: 1800 },
  { code: '1h', label: '1H', seconds: 3600 },
  { code: '2h', label: '2H', seconds: 7200 },
  { code: '3h', label: '3H', seconds: 10800 },
  { code: '4h', label: '4H', seconds: 14400 },
  { code: '6h', label: '6H', seconds: 21600 },
  { code: '8h', label: '8H', seconds: 28800 },
  { code: '12h', label: '12H', seconds: 43200 },
  { code: '1d', label: '1D', seconds: 86400 },
  { code: '2d', label: '2D', seconds: 172800 },
  { code: '3d', label: '3D', seconds: 259200 },
  { code: '1w', label: '1W', seconds: 604800 },
  { code: '1M', label: '1M', seconds: 2592000 },
]

/** Sub-minute intervals built from exchange prints, not from an OHLC endpoint. */
export const TICK_DERIVED_CODES = new Set(['1s', '2s', '5s', '10s', '15s', '30s'])
const TICK_VENUES = new Set<VenueId>(['coinbase', 'kraken'])

export const TF_MAP = new Map(TIMEFRAMES.map((tf) => [tf.code, tf]))

export function tfInfo(code: string): Timeframe {
  return TF_MAP.get(code) ?? TIMEFRAMES[0]
}

const NATIVE: Record<VenueId, string[]> = {
  coinbase: ['1m', '5m', '15m', '1h', '6h', '1d'],
  kraken: ['1m', '5m', '15m', '30m', '1h', '4h', '6h', '12h', '1d', '1w'],
  yahoo: ['1m', '2m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'],
  local: ['1m', '5m', '15m', '1h', '1d'],
  oanda: ['5s', '10s', '15s', '30s', '1m', '2m', '4m', '5m', '10m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d', '1w', '1M'],
  metals: ['1m', '5m', '15m', '30m', '1h', '1d'],
  syntrix: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'],
}

export function isNative(venue: VenueId, code: string): boolean {
  return NATIVE[venue].includes(code)
}

/** Largest native interval that divides the target, so fewer source bars are needed. */
export function derivationSource(
  venue: VenueId,
  code: string,
): { code: string; seconds: number; ratio: number; approximate: boolean; tickDerived?: boolean } | null {
  if (isNative(venue, code)) return null
  // MT5's SyntX feed has a fixed native timeframe set. Do not infer 2m/4m/10m/2h/etc.
  // from lower bars: the bridge only serves the native MT5 periods below.
  if (venue === 'syntrix') return null
  if (venue === 'oanda' && (code === '1s' || code === '2s')) {
    return { code: '5s', seconds: 5, ratio: 5 / tfInfo(code).seconds, approximate: true }
  }
  if (TICK_DERIVED_CODES.has(code) && TICK_VENUES.has(venue)) {
    return { code: 'tick', seconds: 0, ratio: 1, approximate: true, tickDerived: true }
  }
  const target = tfInfo(code)
  const candidates = NATIVE[venue]
    .map(tfInfo)
    .filter((tf) => tf.seconds < target.seconds && target.seconds % tf.seconds === 0)
    .sort((a, b) => b.seconds - a.seconds)
  if (candidates.length) {
    const src = candidates[0]
    return { code: src.code, seconds: src.seconds, ratio: target.seconds / src.seconds, approximate: false }
  }
  if (code === '1M') {
    return { code: '1d', seconds: 86400, ratio: 30, approximate: true }
  }
  return null
}

export function availableTimeframes(venue: VenueId): Timeframe[] {
  return TIMEFRAMES.filter((tf) => isNative(venue, tf.code) || derivationSource(venue, tf.code) !== null)
}

export function bucketStart(time: number, code: string): number {
  if (code === '1M') {
    const d = new Date(time * 1000)
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000)
  }
  if (code === '1w') {
    const d = new Date(time * 1000)
    const day = d.getUTCDay() || 7
    d.setUTCDate(d.getUTCDate() - day + 1)
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000)
  }
  const seconds = tfInfo(code).seconds
  return Math.floor(time / seconds) * seconds
}

export function aggregateCandles(candles: Candle[], targetCode: string): Candle[] {
  if (!candles.length) return []
  const out: Candle[] = []
  let currentBucket = -1
  let current: Candle | null = null
  for (const c of candles) {
    const bucket = bucketStart(c.time, targetCode)
    if (bucket !== currentBucket) {
      if (current) out.push(current)
      currentBucket = bucket
      current = { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }
    } else if (current) {
      current.high = Math.max(current.high, c.high)
      current.low = Math.min(current.low, c.low)
      current.close = c.close
      current.volume += c.volume
    }
  }
  if (current) out.push(current)
  return out
}

const YAHOO_INTERVAL: Record<string, string> = {
  '1m': '1m',
  '2m': '2m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '60m',
  '1d': '1d',
  '1w': '1wk',
  '1M': '1mo',
}

const YAHOO_RANGE: Record<string, string> = {
  '1m': '1mo',
  '2m': '60d',
  '5m': '60d',
  '15m': '60d',
  '30m': '60d',
  '1h': '2y',
  '1d': '10y',
  '1w': 'max',
  '1M': 'max',
}

export function yahooParams(code: string, limit: number): { interval: string; range: string } {
  const src = derivationSource('yahoo', code)
  const base = src?.code ?? code
  const interval = YAHOO_INTERVAL[base] ?? '1d'
  let range = YAHOO_RANGE[base] ?? '1y'
  if (!src && base === '1d' && limit <= 60) range = '3mo'
  if (!src && base === '1h' && limit <= 80) range = '6mo'
  return { interval, range }
}

export function krakenInterval(code: string): number | null {
  const map: Record<string, number> = {
    '1m': 1,
    '5m': 5,
    '15m': 15,
    '30m': 30,
    '1h': 60,
    '4h': 240,
    '6h': 360,
    '12h': 720,
    '1d': 1440,
    '1w': 10080,
  }
  return map[code] ?? null
}

export function coinbaseGranularity(code: string): number | null {
  const map: Record<string, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1h': 3600,
    '6h': 21600,
    '1d': 86400,
  }
  return map[code] ?? null
}

export function oandaGranularity(code: string): string | null {
  const map: Record<string, string> = {
    '5s': 'S5', '10s': 'S10', '15s': 'S15', '30s': 'S30',
    '1m': 'M1', '2m': 'M2', '4m': 'M4', '5m': 'M5', '10m': 'M10', '15m': 'M15', '30m': 'M30',
    '1h': 'H1', '2h': 'H2', '4h': 'H4', '6h': 'H6', '12h': 'H12',
    '1d': 'D', '1w': 'W', '1M': 'M',
  }
  return map[code] ?? null
}

export function timeframeLabel(code: string): string {
  return tfInfo(code).label
}
