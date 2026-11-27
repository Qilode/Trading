import type { AssetClass, Candle, Instrument, OrderBook, Ticker, Trade, VenueId } from '../shared/types'
import { aggregateCandles, derivationSource, oandaGranularity } from '../shared/timeframes'
import type { Provider } from './providers'
import { OANDA_PRACTICE_BASE, getOandaCredentials, oandaHeaders } from './oanda'

/* ------------------------------------------------------------------ */
/* OANDA v20 — PRACTICE ONLY, optional local API key                   */
/* ------------------------------------------------------------------ */

interface OandaCandle {
  time: string
  open?: string; high?: string; low?: string; close?: string; volume?: number; complete?: boolean
  openBid?: string; highBid?: string; lowBid?: string; closeBid?: string
  mid?: { o?: string; h?: string; l?: string; c?: string }
  bid?: { o?: string; h?: string; l?: string; c?: string }
  ask?: { o?: string; h?: string; l?: string; c?: string }
}

const OANDA_INSTRUMENTS: Instrument[] = [
  { symbol: 'XAU_USD', name: 'Gold / US Dollar', venue: 'oanda', assetClass: 'commodity', exchange: 'OANDA Practice', precision: 2 },
  { symbol: 'XAG_USD', name: 'Silver / US Dollar', venue: 'oanda', assetClass: 'commodity', exchange: 'OANDA Practice', precision: 3 },
  { symbol: 'EUR_USD', name: 'Euro / US Dollar', venue: 'oanda', assetClass: 'forex', exchange: 'OANDA Practice', precision: 5 },
  { symbol: 'GBP_USD', name: 'British Pound / US Dollar', venue: 'oanda', assetClass: 'forex', exchange: 'OANDA Practice', precision: 5 },
  { symbol: 'USD_JPY', name: 'US Dollar / Japanese Yen', venue: 'oanda', assetClass: 'forex', exchange: 'OANDA Practice', precision: 3 },
  { symbol: 'AUD_USD', name: 'Australian Dollar / US Dollar', venue: 'oanda', assetClass: 'forex', exchange: 'OANDA Practice', precision: 5 },
  { symbol: 'SPX500_USD', name: 'US 500 Index', venue: 'oanda', assetClass: 'index', exchange: 'OANDA Practice', precision: 2 },
  { symbol: 'NAS100_USD', name: 'US Nasdaq 100 Index', venue: 'oanda', assetClass: 'index', exchange: 'OANDA Practice', precision: 2 },
  { symbol: 'US30_USD', name: 'US Dow Jones Index', venue: 'oanda', assetClass: 'index', exchange: 'OANDA Practice', precision: 2 },
  { symbol: 'DE30_EUR', name: 'Germany 30 Index', venue: 'oanda', assetClass: 'index', exchange: 'OANDA Practice', precision: 2 },
]

function num(v: string | number | undefined): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function oandaOHLC(c: OandaCandle): { open: number; high: number; low: number; close: number } {
  const nested = c.mid ?? c.bid ?? c.ask
  return {
    open: num(c.open ?? c.openBid ?? nested?.o),
    high: num(c.high ?? c.highBid ?? nested?.h),
    low: num(c.low ?? c.lowBid ?? nested?.l),
    close: num(c.close ?? c.closeBid ?? nested?.c),
  }
}

export const oandaProvider: Provider = {
  id: 'oanda',
  label: 'OANDA Practice',
  capabilities: { candles: true, trades: false, book: false, search: true, streaming: true },

  async instruments() { return OANDA_INSTRUMENTS },

  async search(query) {
    const q = query.toLowerCase().trim()
    return OANDA_INSTRUMENTS.filter((i) => i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
  },

  async getCandles(symbol, timeframe, limit) {
    if (!getOandaCredentials()) throw new Error('Add an OANDA practice API token in Settings to use this feed.')
    const gran = oandaGranularity(timeframe)
    if (!gran) {
      const src = derivationSource('oanda', timeframe)
      if (!src) throw new Error(`OANDA cannot provide ${timeframe} candles`)
      const raw = await oandaProvider.getCandles(symbol, src.code, Math.min(5000, limit * src.ratio + 5))
      return aggregateCandles(raw, timeframe).slice(-limit)
    }
    const url = `${OANDA_PRACTICE_BASE}/v3/instruments/${encodeURIComponent(symbol)}/candles?granularity=${gran}&count=${Math.min(limit, 5000)}&priceMode=M`
    const res = await fetch(url, { headers: oandaHeaders(), signal: AbortSignal.timeout(20000) })
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error('OANDA token rejected — check the practice token in Settings.')
      throw new Error(`OANDA candles failed (HTTP ${res.status})`)
    }
    const body = await res.json() as { candles?: OandaCandle[]; error?: { errorMessage?: string } }
    if (!body.candles) throw new Error(body.error?.errorMessage ?? 'OANDA returned no candles')
    return body.candles.map((c) => {
      const o = oandaOHLC(c)
      return {
        time: Math.floor(Date.parse(c.time) / 1000),
        open: o.open, high: o.high, low: o.low, close: o.close,
        volume: num(c.volume),
      }
    }).filter((c) => c.open > 0 && c.close > 0)
  },

  async getTicker(symbol) {
    const creds = getOandaCredentials()
    if (!creds) return null
    const headers = oandaHeaders()
    const [priceRes, dayRes] = await Promise.all([
      fetch(`${OANDA_PRACTICE_BASE}/v3/accounts/${creds.accountId}/pricing?instruments=${encodeURIComponent(symbol)}`, { headers, signal: AbortSignal.timeout(15000) }),
      fetch(`${OANDA_PRACTICE_BASE}/v3/instruments/${encodeURIComponent(symbol)}/candles?granularity=D&count=2&priceMode=M`, { headers, signal: AbortSignal.timeout(15000) }).catch(() => null),
    ])
    if (!priceRes.ok) throw new Error(`OANDA pricing failed (HTTP ${priceRes.status})`)
    const body = await priceRes.json() as {
      prices?: { instrument: string; bids?: { price: string }[]; asks?: { price: string }[]; closeoutBid?: string; closeoutAsk?: string; timestamp?: string }[]
    }
    const p = body.prices?.[0]
    if (!p) return null
    const bid = num(p.closeoutBid ?? p.bids?.[0]?.price)
    const ask = num(p.closeoutAsk ?? p.asks?.[0]?.price)
    const price = bid && ask ? (bid + ask) / 2 : bid || ask
    let open = price
    if (dayRes?.ok) {
      const d = await dayRes.json() as { candles?: OandaCandle[] }
      open = d.candles?.[0] ? oandaOHLC(d.candles[0]).open : price
      if (!open) open = price
    }
    return {
      symbol, venue: 'oanda', price,
      change: price - open,
      changePct: open ? ((price - open) / open) * 100 : 0,
      volume: 0, bid, ask,
      ts: p.timestamp ? Date.parse(p.timestamp) / 1000 : Date.now() / 1000,
    } as Ticker
  },

  async getTrades() { return [] as Trade[] },
  async getBook() { return null as OrderBook | null },
}

/* ------------------------------------------------------------------ */
/* Spot metals — Swissquote public quotes, session-derived candles      */
/* ------------------------------------------------------------------ */

const METALS: Instrument[] = [
  { symbol: 'XAU/USD', name: 'Gold Spot / US Dollar', venue: 'metals', assetClass: 'commodity', exchange: 'Swissquote spot', precision: 2 },
  { symbol: 'XAG/USD', name: 'Silver Spot / US Dollar', venue: 'metals', assetClass: 'commodity', exchange: 'Swissquote spot', precision: 3 },
]

interface Quote { price: number; bid: number; ask: number; ts: number }
const quoteStore = new Map<string, Quote>()
const candleStore = new Map<string, Candle[]>()

export interface MetalsUpdate { ticker: Ticker; candle: Candle }

export const metalsProvider: Provider = {
  id: 'metals',
  label: 'Spot Metals',
  capabilities: { candles: true, trades: false, book: false, search: true, streaming: false },

  async instruments() { return METALS },
  async search(query) {
    const q = query.toLowerCase().trim()
    return METALS.filter((i) => i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
  },

  async getCandles(symbol, timeframe, limit) {
    const base = candleStore.get(symbol) ?? []
    return aggregateCandles(base, timeframe).slice(-limit)
  },

  async getTicker(symbol) {
    const q = quoteStore.get(symbol)
    if (!q) return null
    return {
      symbol, venue: 'metals', price: q.price, change: 0, changePct: 0,
      volume: 0, bid: q.bid, ask: q.ask, ts: q.ts,
    }
  },

  async getTrades() { return [] as Trade[] },
  async getBook() { return null as OrderBook | null },
}

export async function pollMetalsQuotes(symbols: string[]): Promise<MetalsUpdate[]> {
  const out: MetalsUpdate[] = []
  for (const symbol of symbols) {
    const [base, quote] = symbol.split('/')
    if (!base || !quote) continue
    try {
      const res = await fetch(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${encodeURIComponent(base)}/${encodeURIComponent(quote)}`, {
        headers: { 'User-Agent': 'AXIOMTerminal/1.0' }, signal: AbortSignal.timeout(12000),
      })
      if (!res.ok) continue
      const rows = await res.json() as { spreadProfilePrices?: { bid: number; ask: number }[]; ts?: number }[]
      const level = rows[0]?.spreadProfilePrices?.[0]
      if (!level) continue
      const bid = Number(level.bid), ask = Number(level.ask)
      if (!Number.isFinite(bid) || !Number.isFinite(ask)) continue
      const price = (bid + ask) / 2
      const ts = Date.now() / 1000
      quoteStore.set(symbol, { price, bid, ask, ts })
      const bucket = Math.floor(ts / 60) * 60
      const candles = candleStore.get(symbol) ?? []
      const last = candles.at(-1)
      let candle: Candle
      if (last && last.time === bucket) {
        candle = {
          ...last, high: Math.max(last.high, ask), low: Math.min(last.low, bid), close: price, volume: last.volume + 1,
        }
        candles[candles.length - 1] = candle
      } else {
        candle = { time: bucket, open: price, high: ask, low: bid, close: price, volume: 1 }
        candles.push(candle)
      }
      candleStore.set(symbol, candles.slice(-1200))
      out.push({
        ticker: {
          symbol, venue: 'metals', price, change: 0, changePct: 0, volume: 0,
          bid, ask, ts,
        },
        candle,
      })
    } catch { /* one instrument failing must not stop the other */ }
  }
  return out
}

export function oandaAssetClass(symbol: string): AssetClass {
  if (symbol.includes('XAU') || symbol.includes('XAG')) return 'commodity'
  if (symbol.includes('500') || symbol.includes('NAS') || symbol.includes('US30') || symbol.includes('DE30')) return 'index'
  return 'forex'
}
