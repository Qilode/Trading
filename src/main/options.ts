import type { OptionChain, OptionContract, OptionExpiry, OptionsVenue } from '../shared/types'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJSON<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  let last: unknown
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (AXIOMTerminal/1.0)', Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(20000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json() as T
    } catch (err) { last = err; if (i === 0) await sleep(300) }
  }
  throw last
}

const num = (v: unknown): number => {
  if (v == null || v === '--' || v === '') return 0
  const n = Number(String(v).replace(/[$,%]/g, '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

/* ------------------------------ Nasdaq ------------------------------- */

function upcomingFridays(count: number): OptionExpiry[] {
  const out: OptionExpiry[] = []
  const d = new Date()
  d.setUTCHours(0, 0, 0, 0)
  let added = 0
  while (added < count) {
    if (d.getUTCDay() === 5) {
      const value = d.toISOString().slice(0, 10)
      out.push({ value, label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) })
      added++
    }
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

async function nasdaqChain(underlying: string, expiry: string): Promise<OptionChain> {
  const url = `https://api.nasdaq.com/api/quote/${encodeURIComponent(underlying)}/option-chain?assetclass=stocks&limit=500&fromdate=${encodeURIComponent(expiry)}`
  const json = await getJSON<{
    data?: {
      lastTrade?: string
      table?: { rows?: Record<string, unknown>[] }
    }
  }>(url)
  const rows = json.data?.table?.rows ?? []
  const contracts: OptionContract[] = []
  for (const row of rows) {
    const strike = num(row.strike)
    if (!strike) continue
    const dateLabel = String(row.expiryDate ?? '')
    const base = { strike, expiry: dateLabel || expiry }
    for (const side of ['call', 'put'] as const) {
      const p = side === 'call' ? 'c_' : 'p_'
      contracts.push({
        ...base,
        symbol: `${underlying} ${dateLabel || expiry} ${strike} ${side.toUpperCase()}`,
        side,
        last: num(row[`${p}Last`]),
        bid: num(row[`${p}Bid`]),
        ask: num(row[`${p}Ask`]),
        volume: num(row[`${p}Volume`]),
        openInterest: num(row[`${p}Openinterest`]),
      })
    }
  }
  const spotMatch = json.data?.lastTrade?.match(/\$([\d,.]+)/)
  return {
    venue: 'nasdaq', underlying, expiry,
    spot: spotMatch ? num(spotMatch[1]) : 0,
    contracts, ts: Date.now() / 1000,
    note: 'Nasdaq delayed equity options · bid/ask, volume and open interest · IV/Greeks not provided',
  }
}

/* -------------------------------- OKX -------------------------------- */

interface OkxInstrument {
  instId: string
  expTime: string
  ctVal?: string
  ctMult?: string
}

let okxInstrumentsCache: { ts: number; rows: OkxInstrument[] } | null = null

async function okxInstruments(): Promise<OkxInstrument[]> {
  if (okxInstrumentsCache && Date.now() - okxInstrumentsCache.ts < 5 * 60 * 1000) return okxInstrumentsCache.rows
  const json = await getJSON<{ code: string; data: OkxInstrument[] }>(
    'https://www.okx.com/api/v5/public/instruments?instType=OPTION&uly=BTC-USD',
  )
  if (json.code !== '0') throw new Error('OKX instrument request failed')
  okxInstrumentsCache = { ts: Date.now(), rows: json.data ?? [] }
  return okxInstrumentsCache!.rows
}

function expiryFromInstId(instId: string): string {
  return instId.split('-')[2] ?? ''
}

export async function getOptionExpiries(venue: OptionsVenue, underlying: string): Promise<OptionExpiry[]> {
  if (venue === 'nasdaq') return upcomingFridays(10)
  const rows = await okxInstruments()
  const expiries = new Map<string, number>()
  for (const r of rows) {
    const value = expiryFromInstId(r.instId)
    const ms = Number(r.expTime)
    if (value && Number.isFinite(ms)) expiries.set(value, ms)
  }
  return [...expiries.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 14)
    .map(([value, ms]) => ({ value, label: new Date(ms).toISOString().slice(0, 10) }))
}

async function okxChain(underlying: string, expiry: string): Promise<OptionChain> {
  const instruments = await okxInstruments()
  const [summaryJson, tickersJson, indexJson, oiJson] = await Promise.all([
    getJSON<{ code: string; data: Record<string, string>[] }>(
      `https://www.okx.com/api/v5/public/opt-summary?uly=${encodeURIComponent(underlying)}&expTime=${encodeURIComponent(expiry)}`,
    ),
    getJSON<{ code: string; data: Record<string, string>[] }>(
      `https://www.okx.com/api/v5/market/tickers?instType=OPTION&uly=${encodeURIComponent(underlying)}`,
    ),
    getJSON<{ code: string; data: { idxPx: string }[] }>(
      `https://www.okx.com/api/v5/market/index-tickers?quoteCcy=USD&instId=${encodeURIComponent(underlying)}`,
    ),
    getJSON<{ code: string; data: { instId: string; oi: string; oiCcy?: string }[] }>(
      `https://www.okx.com/api/v5/public/open-interest?instType=OPTION&uly=${encodeURIComponent(underlying)}`,
    ),
  ])
  const summary = new Map((summaryJson.data ?? []).map((r) => [r.instId, r]))
  const tickers = new Map((tickersJson.data ?? []).map((r) => [r.instId, r]))
  const openInterest = new Map((oiJson.data ?? []).map((r) => [r.instId, num(r.oiCcy) || num(r.oi)]))
  const contracts: OptionContract[] = []
  for (const inst of instruments) {
    const parts = inst.instId.split('-')
    if (parts[2] !== expiry) continue
    const strike = num(parts[3])
    const side = parts[4] === 'C' ? 'call' : 'put'
    if (!strike) continue
    const t = tickers.get(inst.instId)
    const s = summary.get(inst.instId)
    contracts.push({
      symbol: inst.instId, side, strike, expiry,
      last: num(t?.last), bid: num(t?.bidPx), ask: num(t?.askPx),
      volume: num(t?.vol24h), openInterest: openInterest.get(inst.instId) ?? 0,
      iv: s ? num(s.markVol) * 100 : undefined,
      delta: s ? num(s.delta) : undefined,
      gamma: s ? num(s.gamma) : undefined,
      theta: s ? num(s.theta) : undefined,
      vega: s ? num(s.vega) : undefined,
    })
  }
  return {
    venue: 'okx', underlying, expiry,
    spot: num(indexJson.data?.[0]?.idxPx),
    contracts, ts: Date.now() / 1000,
    note: 'OKX public crypto options · summary IV/Greeks, 24h volume · delayed, analysis only',
  }
}

export async function getOptionChain(venue: OptionsVenue, underlying: string, expiry: string): Promise<OptionChain> {
  return venue === 'nasdaq' ? nasdaqChain(underlying, expiry) : okxChain(underlying, expiry)
}
