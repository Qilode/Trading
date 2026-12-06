import type { AssetClass, BookLevel, Candle, Instrument, OrderBook, Ticker, Trade, VenueId } from '../shared/types'
import { bucketStart, coinbaseGranularity, derivationSource, krakenInterval, tfInfo, TICK_DERIVED_CODES, yahooParams } from '../shared/timeframes'
import { metalsProvider, oandaProvider } from './providers-extra'
import { syntrixCandles, syntrixQuote, syntrixSymbols } from './syntrix'

const UA = 'Mozilla/5.0 (compatible; AXIOMTerminal/1.0; personal use)'
/** Sub-minute bars from exchange prints — explicitly derived, limited to recent prints. */
function candlesFromTrades(trades: Trade[], code: string): Candle[] {
  const buckets = new Map<number, Candle>()
  for (const t of [...trades].sort((a, b) => a.time - b.time)) {
    const time = bucketStart(Math.floor(t.time), code)
    const c = buckets.get(time) ?? { time, open: t.price, high: t.price, low: t.price, close: t.price, volume: 0 }
    c.high = Math.max(c.high, t.price)
    c.low = Math.min(c.low, t.price)
    c.close = t.price
    c.volume += t.size
    buckets.set(time, c)
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function fetchJSON<T>(url: string, headers: Record<string, string> = {}, attempts = 2): Promise<T> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return (await res.json()) as T
    } catch (err) {
      lastError = err
      if (i < attempts - 1) await sleep(300)
    }
  }
  throw lastError
}

function yahooClass(quoteType?: string): AssetClass {
  switch (quoteType) {
    case 'EQUITY': return 'stock'
    case 'ETF': return 'etf'
    case 'CURRENCY': return 'forex'
    case 'INDEX': return 'index'
    case 'FUTURE': return 'futures'
    case 'COMMODITY': return 'commodity'
    case 'CRYPTO': return 'crypto'
    case 'BOND': return 'bond'
    default: return 'other'
  }
}

export interface Provider {
  id: VenueId
  label: string
  capabilities: { candles: boolean; trades: boolean; book: boolean; search: boolean; streaming: boolean }
  getCandles(symbol: string, timeframe: string, limit: number): Promise<Candle[]>
  search(query: string): Promise<Instrument[]>
  instruments(): Promise<Instrument[]>
  getTicker(symbol: string): Promise<Ticker | null>
  getTrades(symbol: string, since?: string | number): Promise<Trade[]>
  getBook(symbol: string): Promise<OrderBook | null>
}

/* ------------------------------------------------------------------ */
/* Coinbase Exchange — full spot market data, public, no API key        */
/* ------------------------------------------------------------------ */

const CB_BASE = 'https://api.exchange.coinbase.com'

interface CBProduct {
  id: string
  name: string
  status: string
  base_currency: string
  quote_currency: string
}

let cbProductsCache: Instrument[] | null = null

export const coinbaseProvider: Provider = {
  id: 'coinbase',
  label: 'Coinbase Exchange',
  capabilities: { candles: true, trades: true, book: true, search: true, streaming: true },

  async instruments() {
    if (cbProductsCache) return cbProductsCache
    const rows = await fetchJSON<CBProduct[]>(`${CB_BASE}/products`)
    cbProductsCache = rows
      .filter((p) => p.status === 'online')
      .map((p) => ({
        symbol: p.id,
        name: p.name,
        venue: 'coinbase' as VenueId,
        assetClass: 'crypto' as AssetClass,
        exchange: 'Coinbase',
        precision: p.quote_currency === 'USDT' || p.quote_currency === 'USD' ? 2 : 6,
      }))
    return cbProductsCache
  },

  async search(query) {
    const all = await this.instruments()
    const q = query.toLowerCase().trim()
    return all.filter((p) => p.symbol.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)).slice(0, 25)
  },

  async getCandles(symbol, timeframe, limit) {
    if (TICK_DERIVED_CODES.has(timeframe)) {
      const trades = await coinbaseProvider.getTrades(symbol)
      return candlesFromTrades(trades, timeframe).slice(-limit)
    }
    const gran = coinbaseGranularity(timeframe)
    if (!gran) {
      const src = derivationSource('coinbase', timeframe)
      if (!src) throw new Error(`Coinbase cannot provide ${timeframe} candles`)
      const raw = await this.getCandles(symbol, src.code, Math.min(2400, limit * src.ratio + 5))
      return raw.slice(-Math.floor(raw.length / src.ratio))
    }
    let end = Math.floor(Date.now() / 1000)
    let rows: Candle[] = []
    for (let page = 0; page < 8 && rows.length < limit; page++) {
      const start = end - 300 * gran
      const batch = await fetchJSON<number[][] | { message: string }>(
        `${CB_BASE}/products/${encodeURIComponent(symbol)}/candles?granularity=${gran}&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`,
      )
      if (!Array.isArray(batch)) throw new Error(typeof batch === 'object' ? batch.message : 'Invalid Coinbase candles')
      const parsed = batch.map((r) => ({ time: r[0], low: r[1], high: r[2], open: r[3], close: r[4], volume: r[5] }))
      rows = [...parsed.sort((a, b) => a.time - b.time), ...rows]
      end = start
      if (parsed.length < 300) break
    }
    const deduped = rows.filter((c, i) => i === 0 || c.time !== rows[i - 1].time)
    return deduped.slice(-limit)
  },

  async getTicker(symbol) {
    const [t, stats] = await Promise.all([
      fetchJSON<{ price: string; time: string; bid?: string; ask?: string; volume?: string }>(`${CB_BASE}/products/${encodeURIComponent(symbol)}/ticker`),
      fetchJSON<{ open: string; high: string; low: string; volume: string }>(`${CB_BASE}/products/${encodeURIComponent(symbol)}/stats`),
    ])
    const price = Number(t.price)
    const open = Number(stats.open)
    return {
      symbol, venue: 'coinbase', price,
      change: price - open,
      changePct: open ? ((price - open) / open) * 100 : 0,
      volume: Number(stats.volume), high: Number(stats.high), low: Number(stats.low),
      bid: t.bid ? Number(t.bid) : undefined, ask: t.ask ? Number(t.ask) : undefined,
      ts: t.time ? Date.parse(t.time) / 1000 : Date.now() / 1000,
    }
  },

  async getTrades(symbol, since) {
    let url = `${CB_BASE}/products/${encodeURIComponent(symbol)}/trades?limit=100`
    if (since) url += `&after=${since}`
    const rows = await fetchJSON<{ trade_id: number; side: string; size: string; price: string; time: string }[]>(url)
    return rows.map((r) => ({
      id: r.trade_id, price: Number(r.price), size: Number(r.size),
      side: r.side === 'buy' ? ('buy' as const) : ('sell' as const),
      time: Date.parse(r.time) / 1000,
    })).sort((a, b) => b.time - a.time || Number(b.id) - Number(a.id))
  },

  async getBook(symbol) {
    const raw = await fetchJSON<{ bids: [string, string, number][]; asks: [string, string, number][] }>(
      `${CB_BASE}/products/${encodeURIComponent(symbol)}/book?level=2`,
    )
    const map = (levels: [string, string, number][]): BookLevel[] => levels.map(([price, size, orders]) => ({
      price: Number(price), size: Number(size), orders,
    }))
    return { bids: map(raw.bids).slice(0, 25), asks: map(raw.asks).slice(0, 25), ts: Date.now() / 1000 }
  },
}

/* ------------------------------------------------------------------ */
/* Kraken — secondary spot venue, REST polled                          */
/* ------------------------------------------------------------------ */

const K_BASE = 'https://api.kraken.com/0/public'

function krakenPair(symbol: string): string {
  return symbol.replace(/\//g, '').replace(/^XBT/, 'XBT').toUpperCase()
}

let krakenPairsCache: Instrument[] | null = null

export const krakenProvider: Provider = {
  id: 'kraken',
  label: 'Kraken',
  capabilities: { candles: true, trades: true, book: true, search: true, streaming: false },

  async instruments() {
    if (krakenPairsCache) return krakenPairsCache
    const json = await fetchJSON<{ result: Record<string, { altname: string; status: string; wsname?: string }> }>(`${K_BASE}/AssetPairs`)
    krakenPairsCache = Object.entries(json.result)
      .filter(([, v]) => v.status === 'online' && !v.altname.includes('.d'))
      .map(([key, v]) => ({
        symbol: v.wsname ?? key,
        name: v.altname,
        venue: 'kraken' as VenueId,
        assetClass: 'crypto' as AssetClass,
        exchange: 'Kraken',
        precision: 2,
      }))
      .slice(0, 400)
    return krakenPairsCache
  },

  async search(query) {
    const all = await this.instruments()
    const q = query.toLowerCase().trim()
    return all.filter((p) => p.symbol.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)).slice(0, 25)
  },

  async getCandles(symbol, timeframe, limit) {
    if (TICK_DERIVED_CODES.has(timeframe)) {
      const trades = await krakenProvider.getTrades(symbol)
      return candlesFromTrades(trades, timeframe).slice(-limit)
    }
    const interval = krakenInterval(timeframe)
    if (!interval) {
      const src = derivationSource('kraken', timeframe)
      if (!src) throw new Error(`Kraken cannot provide ${timeframe} candles`)
      const raw = await this.getCandles(symbol, src.code, Math.min(720, limit * src.ratio + 5))
      const { aggregateCandles } = await import('../shared/timeframes')
      return aggregateCandles(raw, timeframe).slice(-limit)
    }
    const json = await fetchJSON<{ error: string[]; result: Record<string, (string | number)[][]> }>(
      `${K_BASE}/OHLC?pair=${encodeURIComponent(krakenPair(symbol))}&interval=${interval}`,
    )
    if (json.error?.length) throw new Error(json.error.join(', '))
    const key = Object.keys(json.result).find((k) => Array.isArray(json.result[k]))
    if (!key) throw new Error('Kraken returned no OHLC data')
    return json.result[key].map((r) => ({
      time: Number(r[0]), open: Number(r[1]), high: Number(r[2]), low: Number(r[3]),
      close: Number(r[4]), volume: Number(r[6]),
    }))
  },

  async getTicker(symbol) {
    const json = await fetchJSON<{ error: string[]; result: Record<string, Record<string, string[]>> }>(
      `${K_BASE}/Ticker?pair=${encodeURIComponent(krakenPair(symbol))}`,
    )
    if (json.error?.length) throw new Error(json.error.join(', '))
    const t = Object.values(json.result)[0]
    const price = Number(t.c[0])
    const open = Number(t.o)
    return {
      symbol, venue: 'kraken', price,
      change: price - open,
      changePct: open ? ((price - open) / open) * 100 : 0,
      volume: Number(t.v[1]), high: Number(t.h[1]), low: Number(t.l[1]),
      bid: Number(t.b[0]), ask: Number(t.a[0]), ts: Date.now() / 1000,
    }
  },

  async getTrades(symbol, since) {
    const url = `${K_BASE}/Trades?pair=${encodeURIComponent(krakenPair(symbol))}${since ? `&since=${since}` : ''}`
    const json = await fetchJSON<{ error: string[]; result: { [key: string]: (string | number)[][] | number } }>(url)
    if (json.error?.length) throw new Error(json.error.join(', '))
    const key = Object.keys(json.result).find((k) => Array.isArray(json.result[k]))
    if (!key) return []
    const rows = json.result[key] as (string | number)[][]
    return rows.slice(-100).map((r) => ({
      id: String(r[5]), price: Number(r[0]), size: Number(r[1]), time: Number(r[2]),
      side: String(r[3]) === 'b' ? ('buy' as const) : ('sell' as const),
    })).sort((a, b) => b.time - a.time)
  },

  async getBook(symbol) {
    const json = await fetchJSON<{ error: string[]; result: Record<string, { bids: string[][]; asks: string[][] }> }>(
      `${K_BASE}/Depth?pair=${encodeURIComponent(krakenPair(symbol))}&count=25`,
    )
    if (json.error?.length) throw new Error(json.error.join(', '))
    const d = Object.values(json.result)[0]
    const map = (levels: string[][]): BookLevel[] => levels.map((l) => ({ price: Number(l[0]), size: Number(l[1]), orders: 1 }))
    return { bids: map(d.bids).slice(0, 25), asks: map(d.asks).slice(0, 25), ts: Date.now() / 1000 }
  },
}

/* ------------------------------------------------------------------ */
/* Yahoo Finance — stocks, ETFs, indices, forex, futures, commodities   */
/* ------------------------------------------------------------------ */

const Y_BASE = 'https://query1.finance.yahoo.com'

interface YahooChart {
  chart: {
    result: {
      meta: {
        symbol: string
        currency: string
        regularMarketPrice?: number
        chartPreviousClose?: number
        previousClose?: number
        regularMarketVolume?: number
        regularMarketDayHigh?: number
        regularMarketDayLow?: number
        regularMarketTime?: number
        exchangeName?: string
        instrumentType?: string
      } | null
      timestamp: number[] | null
      indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] }
    }[] | null
    error: { code: string; description: string } | null
  }
}

export const yahooProvider: Provider = {
  id: 'yahoo',
  label: 'Yahoo Finance',
  capabilities: { candles: true, trades: false, book: false, search: true, streaming: false },

  async getCandles(symbol, timeframe, limit) {
    const { interval, range } = yahooParams(timeframe, limit)
    const url = `${Y_BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false&events=div%2Csplits`
    const json = await fetchJSON<YahooChart>(url)
    const r = json.chart.result?.[0]
    if (!r?.timestamp) throw new Error(json.chart.error?.description ?? `No Yahoo data for ${symbol}`)
    const q = r.indicators.quote[0]
    const out: Candle[] = []
    for (let i = 0; i < r.timestamp.length; i++) {
      const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i]
      if (o == null || h == null || l == null || c == null) continue
      out.push({ time: r.timestamp[i], open: o, high: h, low: l, close: c, volume: q.volume[i] ?? 0 })
    }
    const src = derivationSource('yahoo', timeframe)
    return (src ? aggregateLocal(out, timeframe) : out).slice(-limit)
  },

  async search(query) {
    if (!query.trim()) return []
    const url = `${Y_BASE}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=20&newsCount=0&enableFuzzyQuery=false`
    const json = await fetchJSON<{ quotes?: {
      symbol: string; shortname?: string; longname?: string; quoteType?: string; exchange?: string; exchDisp?: string
    }[] }>(url)
    return (json.quotes ?? []).map((q) => ({
      symbol: q.symbol,
      name: q.shortname || q.longname || q.symbol,
      venue: 'yahoo' as VenueId,
      assetClass: yahooClass(q.quoteType),
      exchange: q.exchDisp || q.exchange,
      precision: yahooClass(q.quoteType) === 'forex' ? 5 : 2,
    }))
  },

  async instruments() {
    return [
      { symbol: 'AAPL', name: 'Apple Inc.', venue: 'yahoo', assetClass: 'stock', exchange: 'NasdaqGS' },
      { symbol: 'NVDA', name: 'NVIDIA Corporation', venue: 'yahoo', assetClass: 'stock', exchange: 'NasdaqGS' },
      { symbol: 'MSFT', name: 'Microsoft Corporation', venue: 'yahoo', assetClass: 'stock', exchange: 'NasdaqGS' },
      { symbol: 'TSLA', name: 'Tesla, Inc.', venue: 'yahoo', assetClass: 'stock', exchange: 'NasdaqGS' },
      { symbol: 'SPY', name: 'SPDR S&P 500 ETF', venue: 'yahoo', assetClass: 'etf', exchange: 'NYSE Arca' },
      { symbol: 'QQQ', name: 'Invesco QQQ Trust', venue: 'yahoo', assetClass: 'etf', exchange: 'NasdaqGS' },
      { symbol: '^GSPC', name: 'S&P 500', venue: 'yahoo', assetClass: 'index', exchange: 'SNP' },
      { symbol: '^NDX', name: 'Nasdaq 100', venue: 'yahoo', assetClass: 'index', exchange: 'Nasdaq' },
      { symbol: '^DJI', name: 'Dow Jones Industrial Average', venue: 'yahoo', assetClass: 'index', exchange: 'NYSE' },
      { symbol: '^FTSE', name: 'FTSE 100', venue: 'yahoo', assetClass: 'index', exchange: 'LSE' },
      { symbol: '^GDAXI', name: 'DAX 40', venue: 'yahoo', assetClass: 'index', exchange: 'XETRA' },
      { symbol: 'ES=F', name: 'S&P 500 Futures', venue: 'yahoo', assetClass: 'futures', exchange: 'CME' },
      { symbol: 'NQ=F', name: 'Nasdaq 100 Futures', venue: 'yahoo', assetClass: 'futures', exchange: 'CME' },
      { symbol: 'GC=F', name: 'Gold Futures', venue: 'yahoo', assetClass: 'commodity', exchange: 'COMEX' },
      { symbol: 'SI=F', name: 'Silver Futures', venue: 'yahoo', assetClass: 'commodity', exchange: 'COMEX' },
      { symbol: 'HG=F', name: 'Copper Futures', venue: 'yahoo', assetClass: 'commodity', exchange: 'COMEX' },
      { symbol: 'CL=F', name: 'Crude Oil Futures', venue: 'yahoo', assetClass: 'commodity', exchange: 'NYMEX' },
      { symbol: 'EURUSD=X', name: 'EUR / USD', venue: 'yahoo', assetClass: 'forex', exchange: 'CCY' },
      { symbol: 'GBPUSD=X', name: 'GBP / USD', venue: 'yahoo', assetClass: 'forex', exchange: 'CCY' },
      { symbol: 'USDJPY=X', name: 'USD / JPY', venue: 'yahoo', assetClass: 'forex', exchange: 'CCY' },
    ].map((i) => ({ ...i, precision: i.assetClass === 'forex' ? 5 : 2 })) as Instrument[]
  },

  async getTicker(symbol) {
    const url = `${Y_BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`
    const json = await fetchJSON<YahooChart>(url)
    const m = json.chart.result?.[0]?.meta
    if (!m?.regularMarketPrice) return null
    const prev = m.chartPreviousClose ?? m.previousClose ?? m.regularMarketPrice
    return {
      symbol, venue: 'yahoo', price: m.regularMarketPrice,
      change: m.regularMarketPrice - prev,
      changePct: prev ? ((m.regularMarketPrice - prev) / prev) * 100 : 0,
      volume: m.regularMarketVolume ?? 0,
      high: m.regularMarketDayHigh, low: m.regularMarketDayLow,
      ts: m.regularMarketTime ?? Date.now() / 1000,
    }
  },

  async getTrades() { return [] },
  async getBook() { return null },
}

function aggregateLocal(candles: Candle[], targetCode: string): Candle[] {
  // Local import of the aggregator avoids a circular import at module init.
  const bucket = (t: number) => {
    const d = new Date(t * 1000)
    if (targetCode === '1M') return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000)
    if (targetCode === '1w') {
      const day = d.getUTCDay() || 7
      d.setUTCDate(d.getUTCDate() - day + 1)
      return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000)
    }
    const seconds = { '3m': 180, '2h': 7200, '4h': 14400, '12h': 43200 }[targetCode] ?? 86400
    return Math.floor(t / seconds) * seconds
  }
  const out: Candle[] = []
  let b = -1
  let cur: Candle | null = null
  for (const c of candles) {
    const next = bucket(c.time)
    if (next !== b) {
      if (cur) out.push(cur)
      b = next
      cur = { ...c, time: next }
    } else if (cur) {
      cur.high = Math.max(cur.high, c.high)
      cur.low = Math.min(cur.low, c.low)
      cur.close = c.close
      cur.volume += c.volume
    }
  }
  if (cur) out.push(cur)
  return out
}

/* ------------------------------------------------------------------ */
/* SyntX / Weltrade synthetic indices — read-only local MT5 bridge        */
/* ------------------------------------------------------------------ */

export const syntrixProvider: Provider = {
  id: 'syntrix',
  label: 'SyntX (Weltrade MT5)',
  capabilities: { candles: true, trades: false, book: false, search: true, streaming: false },

  async instruments() {
    const rows = await syntrixSymbols()
    return rows.map((row) => ({
      symbol: row.symbol,
      name: row.description || row.symbol,
      venue: 'syntrix' as const,
      assetClass: 'index' as const,
      exchange: 'Weltrade SyntX',
      precision: row.digits,
      tickSize: row.tickSize,
      family: row.family,
    }))
  },

  async search(query) {
    const rows = await syntrixSymbols()
    const q = query.toLowerCase().trim()
    if (!q || /^(syntx|synthetic|synthetics?)$/.test(q)) {
      return rows.slice(0, 41).map((row) => ({
        symbol: row.symbol,
        name: row.description || row.symbol,
        venue: 'syntrix' as const,
        assetClass: 'index' as const,
        exchange: 'Weltrade SyntX',
        precision: row.digits,
        tickSize: row.tickSize,
        family: row.family,
      }))
    }
    return rows
      .filter((row) =>
        row.symbol.toLowerCase().includes(q)
        || row.description.toLowerCase().includes(q)
        || row.family.toLowerCase().includes(q))
      .slice(0, 41)
      .map((row) => ({
        symbol: row.symbol,
        name: row.description || row.symbol,
        venue: 'syntrix' as const,
        assetClass: 'index' as const,
        exchange: 'Weltrade SyntX',
        precision: row.digits,
        tickSize: row.tickSize,
        family: row.family,
      }))
  },

  async getCandles(symbol, timeframe, limit) {
    const supported = new Set(['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'])
    if (!supported.has(timeframe)) {
      throw new Error(
        `SyntX does not support ${timeframe} candles. Use one of: ${[...supported].join(', ')}.`,
      )
    }
    try {
      return await syntrixCandles(symbol, timeframe, limit)
    } catch (err) {
      throw new Error(
        `SyntX candle error: ${err instanceof Error ? err.message : String(err)}. SyntX candles come from the local MT5 terminal; MT5 supports 1m and higher.`,
      )
    }
  },

  async getTicker(symbol) {
    try {
      const quote = await syntrixQuote(symbol)
      const open = quote.sessionOpen || quote.last || quote.bid
      return {
        symbol, venue: 'syntrix' as const,
        price: quote.last,
        change: quote.last - open,
        changePct: open ? ((quote.last - open) / open) * 100 : 0,
        volume: 0,
        bid: quote.bid, ask: quote.ask,
        ts: quote.time || Date.now() / 1000,
      }
    } catch {
      return null
    }
  },

  async getTrades() { return [] as Trade[] },
  async getBook() { return null as OrderBook | null },
}

export const PROVIDERS: Record<VenueId, Provider> = {
  coinbase: coinbaseProvider,
  kraken: krakenProvider,
  yahoo: yahooProvider,
  local: {
    ...coinbaseProvider,
    id: 'local',
    label: 'Local CSV / JSON',
    capabilities: { candles: true, trades: false, book: false, search: false, streaming: false },
  },
  oanda: oandaProvider,
  metals: metalsProvider,
  syntrix: syntrixProvider,
}
