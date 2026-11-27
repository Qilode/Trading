import type { Candle, OrderBook, Trade } from '../../../shared/types'

export function estimateTick(price: number): number {
  if (price >= 1000) return 0.1
  if (price >= 100) return 0.01
  if (price >= 1) return 0.001
  if (price >= 0.1) return 0.0001
  return 0.00001
}

export interface FootprintRow {
  price: number
  buy: number
  sell: number
  total: number
  delta: number
}

export function computeFootprint(trades: Trade[], tick: number, rowCount = 12): FootprintRow[] {
  const map = new Map<number, FootprintRow>()
  for (const t of trades) {
    const price = Math.round(t.price / tick) * tick
    const row = map.get(price) ?? { price, buy: 0, sell: 0, total: 0, delta: 0 }
    if (t.side === 'buy') row.buy += t.size
    else row.sell += t.size
    row.total += t.size
    row.delta = row.buy - row.sell
    map.set(price, row)
  }
  const rows = [...map.values()].sort((a, b) => b.price - a.price)
  if (rows.length <= rowCount) return rows
  const mid = Math.floor(rows.length / 2)
  return rows.slice(Math.max(0, mid - Math.floor(rowCount / 2)), mid + Math.ceil(rowCount / 2))
}

export interface CVDPoint { time: number; value: number }

export function computeCVD(trades: Trade[]): CVDPoint[] {
  const sorted = [...trades].sort((a, b) => a.time - b.time || Number(a.id) - Number(b.id))
  let delta = 0
  const out: CVDPoint[] = []
  for (const t of sorted) {
    delta += t.side === 'buy' ? t.size : -t.size
    out.push({ time: t.time, value: delta })
  }
  return out
}

export interface ProfileRow {
  low: number
  high: number
  volume: number
  mid: number
}

export interface VolumeProfile {
  rows: ProfileRow[]
  poc: number
  vaHigh: number
  vaLow: number
  maxVolume: number
}

export function computeVolumeProfile(bars: Candle[], bins = 22): VolumeProfile | null {
  if (!bars.length) return null
  let lo = Infinity, hi = -Infinity
  for (const b of bars) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high) }
  if (!Number.isFinite(lo) || hi <= lo) return null
  const width = (hi - lo) / bins
  const buckets = new Array(bins).fill(0) as number[]
  for (const b of bars) {
    const typical = (b.high + b.low + b.close) / 3
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((typical - lo) / width)))
    buckets[idx] += b.volume
  }
  const rows = buckets.map((volume, i) => ({
    low: lo + i * width,
    high: lo + (i + 1) * width,
    mid: lo + (i + 0.5) * width,
    volume,
  }))
  const pocIndex = buckets.indexOf(Math.max(...buckets))
  const total = buckets.reduce((a, b) => a + b, 0)
  let accumulated = buckets[pocIndex]
  let lower = pocIndex, upper = pocIndex
  while (accumulated < total * 0.68 && (lower > 0 || upper < bins - 1)) {
    const down = lower > 0 ? buckets[lower - 1] : -1
    const up = upper < bins - 1 ? buckets[upper + 1] : -1
    if (up >= down) { upper++; accumulated += buckets[upper] }
    else { lower--; accumulated += buckets[lower] }
  }
  return {
    rows,
    poc: rows[pocIndex].mid,
    vaHigh: rows[upper].high,
    vaLow: rows[lower].low,
    maxVolume: Math.max(...buckets),
  }
}

export function bookImbalance(book: OrderBook | null): number {
  if (!book) return 0
  const bid = book.bids.reduce((a, l) => a + l.price * l.size, 0)
  const ask = book.asks.reduce((a, l) => a + l.price * l.size, 0)
  const total = bid + ask
  return total > 0 ? (bid - ask) / total * 100 : 0
}
