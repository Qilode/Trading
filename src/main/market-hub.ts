import type { Candle, FeedEvent, Instrument, SubscribeRequest, Ticker, Trade, VenueId } from '../shared/types'
import { bucketStart } from '../shared/timeframes'
import { PROVIDERS } from './providers'
import { pollMetalsQuotes } from './providers-extra'
import { OANDA_STREAM_BASE, getOandaCredentials, oandaHeaders } from './oanda'

type Listener = (event: FeedEvent) => void

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class MarketHub {
  private listeners = new Set<Listener>()
  private active: SubscribeRequest | null = null
  private ws: WebSocket | null = null
  private watchWs: WebSocket | null = null
  private pollTimers: NodeJS.Timeout[] = []
  private currentCandle: Candle | null = null
  private candleTimer: NodeJS.Timeout | null = null
  private lastTradeId: string | number | undefined
  private reconnectAttempt = 0
  private oandaStreamAbort: AbortController | null = null
  private destroyed = false

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(event: FeedEvent) {
    for (const l of this.listeners) {
      try { l(event) } catch { /* a broken listener must not stop the feed */ }
    }
  }

  private status(venue: VenueId, state: 'connecting' | 'live' | 'polling' | 'error', message: string) {
    this.emit({ type: 'status', venue, state, message })
  }

  async getCandles(req: { venue: VenueId; symbol: string; timeframe: string; limit: number }): Promise<Candle[]> {
    const provider = PROVIDERS[req.venue]
    return provider.getCandles(req.symbol, req.timeframe, Math.min(req.limit, 2000))
  }

  async getInstruments(venue: VenueId): Promise<Instrument[]> {
    return PROVIDERS[venue].instruments()
  }

  async search(query: string): Promise<Instrument[]> {
    const results = await Promise.allSettled([
      PROVIDERS.coinbase.search(query),
      PROVIDERS.kraken.search(query),
      PROVIDERS.yahoo.search(query),
      PROVIDERS.oanda.search(query),
      PROVIDERS.metals.search(query),
    ])
    const seen = new Set<string>()
    const out: Instrument[] = []
    for (const r of results) {
      if (r.status !== 'fulfilled') continue
      for (const item of r.value) {
        const key = `${item.venue}:${item.symbol}`
        if (!seen.has(key)) { seen.add(key); out.push(item) }
      }
    }
    return out.slice(0, 40)
  }

  async subscribe(req: SubscribeRequest): Promise<void> {
    this.active = req
    this.reconnectAttempt = 0
    this.stopFeeds()
    this.status(req.venue, 'connecting', `Connecting to ${PROVIDERS[req.venue].label}…`)
    try {
      if (req.venue === 'coinbase') {
        const seed = await PROVIDERS.coinbase.getCandles(req.symbol, req.timeframe, 3)
        this.currentCandle = seed.at(-1) ?? null
        await this.connectCoinbase(req)
      } else if (req.venue === 'kraken') {
        this.startKrakenPolling(req)
      } else if (req.venue === 'yahoo') {
        const seed = await PROVIDERS.yahoo.getCandles(req.symbol, req.timeframe, 3)
        this.currentCandle = seed.at(-1) ?? null
        this.startYahooPolling(req)
      } else if (req.venue === 'oanda') {
        void this.startOandaStream(req).catch(() => {})
      } else if (req.venue === 'metals') {
        this.startMetalsPolling(req)
      } else {
        this.status(req.venue, 'polling', 'Local dataset loaded')
      }
      this.startWatchlistPolling(req.watchlist)
    } catch (err) {
      this.status(req.venue, 'error', err instanceof Error ? err.message : String(err))
      this.emit({ type: 'error', venue: req.venue, message: err instanceof Error ? err.message : String(err) })
    }
  }

  unsubscribe(): void {
    this.active = null
    this.stopFeeds()
  }

  destroy(): void {
    this.destroyed = true
    this.stopFeeds()
    this.listeners.clear()
  }

  private stopFeeds() {
    this.closeWatchWs()
    if (this.ws) {
      const ws = this.ws
      this.ws = null
      try { ws.close() } catch { /* already closed */ }
    }
    for (const t of this.pollTimers) clearInterval(t)
    this.pollTimers = []
    if (this.oandaStreamAbort) { this.oandaStreamAbort.abort(); this.oandaStreamAbort = null }
    if (this.candleTimer) { clearTimeout(this.candleTimer); this.candleTimer = null }
    this.currentCandle = null
    this.lastTradeId = undefined
  }

  /* ----------------------------- Coinbase WS ---------------------------- */

  private async connectCoinbase(req: SubscribeRequest) {
    const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com')
    this.ws = ws
    const watch = req.watchlist.filter((i) => i.venue === 'coinbase').map((i) => i.symbol)
    const products = [...new Set([req.symbol, ...watch])].slice(0, 50)

    ws.onopen = () => {
      this.reconnectAttempt = 0
      ws.send(JSON.stringify({
        type: 'subscribe',
        product_ids: [req.symbol],
        channels: ['ticker', 'matches'],
      }))
      const others = products.filter((p) => p !== req.symbol)
      if (others.length) ws.send(JSON.stringify({ type: 'subscribe', product_ids: others, channels: ['ticker'] }))
      this.status('coinbase', 'live', 'WebSocket tick + tape · depth polled 2s')
      this.startBookPolling(req)
    }

    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(String(ev.data)) } catch { return }
      const type = String(msg.type ?? '')

      if (type === 'ticker') {
        const symbol = String(msg.product_id)
        const price = Number(msg.price)
        if (!Number.isFinite(price)) return
        const open = Number(msg.open_24h) || price
        const ticker: Ticker = {
          symbol, venue: 'coinbase', price,
          change: price - open,
          changePct: open ? ((price - open) / open) * 100 : 0,
          volume: Number(msg.volume_24h ?? 0),
          high: Number(msg.high_24h) || undefined,
          low: Number(msg.low_24h) || undefined,
          bid: Number(msg.best_bid) || undefined,
          ask: Number(msg.best_ask) || undefined,
          ts: msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000,
        }
        this.emit({ type: 'ticker', ticker })
      }

      if (type === 'match' && msg.product_id === req.symbol) {
        const trade: Trade = {
          id: String(msg.trade_id), price: Number(msg.price), size: Number(msg.size),
          side: msg.side === 'buy' ? 'buy' : 'sell',
          time: msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000,
        }
        this.emit({ type: 'trade', venue: 'coinbase', symbol: req.symbol, trades: [trade] })
        this.applyTickToCandle(trade.price, trade.size, trade.time, req.timeframe, 'coinbase', req.symbol)
      }

      if (msg.product_id === req.symbol && (type === 'snapshot' || type === 'l2update')) {
        this.handleCoinbaseBook(msg, req)
      }
    }

    ws.onclose = () => {
      if (this.ws !== ws || this.destroyed || this.active?.symbol !== req.symbol) return
      this.status('coinbase', 'connecting', 'Reconnecting…')
      const delay = Math.min(1000 * 2 ** this.reconnectAttempt++, 15000)
      setTimeout(() => {
        if (this.destroyed || this.active?.symbol !== req.symbol) return
        void this.connectCoinbase(req)
      }, delay)
    }

    ws.onerror = () => this.status('coinbase', 'error', 'WebSocket error — retrying')
  }

  private bookState: { bids: Map<string, number>; asks: Map<string, number> } = { bids: new Map(), asks: new Map() }
  private bookTimerOut: NodeJS.Timeout | null = null

  private handleCoinbaseBook(msg: Record<string, unknown>, req: SubscribeRequest) {
    if (msg.type === 'snapshot') {
      this.bookState.bids.clear()
      this.bookState.asks.clear()
      for (const row of (msg.bids as [string, string][]) ?? []) this.bookState.bids.set(row[0], Number(row[1]))
      for (const row of (msg.asks as [string, string][]) ?? []) this.bookState.asks.set(row[0], Number(row[1]))
    } else if (msg.type === 'l2update') {
      for (const change of (msg.changes as [string, string, string][]) ?? []) {
        const [side, price, size] = change
        const map = side === 'buy' ? this.bookState.bids : this.bookState.asks
        if (Number(size) === 0) map.delete(price)
        else map.set(price, Number(size))
      }
    }
    if (this.bookTimerOut) return
    this.bookTimerOut = setTimeout(() => {
      this.bookTimerOut = null
      const toLevels = (map: Map<string, number>) => [...map.entries()]
        .map(([price, size]) => ({ price: Number(price), size, orders: 1 }))
        .sort((a, b) => b.price - a.price)
      const bids = toLevels(this.bookState.bids).slice(0, 25)
      const asks = toLevels(this.bookState.asks).sort((a, b) => a.price - b.price).slice(0, 25)
      this.emit({ type: 'book', venue: 'coinbase', symbol: req.symbol, book: { bids, asks, ts: Date.now() / 1000 } })
    }, 150)
  }

  private closeWatchWs() {
    if (!this.watchWs) return
    const ws = this.watchWs
    this.watchWs = null
    try { ws.close() } catch { /* already closed */ }
  }

  private connectWatchWs(products: string[]) {
    if (this.watchWs) return
    const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com')
    this.watchWs = ws
    ws.onopen = () => ws.send(JSON.stringify({ type: 'subscribe', product_ids: products, channels: ['ticker'] }))
    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(String(ev.data)) } catch { return }
      if (msg.type !== 'ticker') return
      const price = Number(msg.price)
      if (!Number.isFinite(price)) return
      const open = Number(msg.open_24h) || price
      this.emit({
        type: 'ticker',
        ticker: {
          symbol: String(msg.product_id), venue: 'coinbase', price,
          change: price - open,
          changePct: open ? ((price - open) / open) * 100 : 0,
          volume: Number(msg.volume_24h ?? 0),
          high: Number(msg.high_24h) || undefined,
          low: Number(msg.low_24h) || undefined,
          bid: Number(msg.best_bid) || undefined,
          ask: Number(msg.best_ask) || undefined,
          ts: msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000,
        },
      })
    }
    ws.onclose = () => {
      if (this.watchWs !== ws || this.destroyed) return
      this.watchWs = null
      setTimeout(() => {
        if (!this.destroyed && this.active?.venue !== 'coinbase') this.connectWatchWs(products)
      }, 3000)
    }
  }

  private startWatchlistPolling(watchlist: Instrument[]) {
    const cbSymbols = watchlist.filter((i) => i.venue === 'coinbase').slice(0, 25).map((i) => i.symbol)
    if (this.active?.venue !== 'coinbase' && cbSymbols.length) this.connectWatchWs(cbSymbols)
    else this.closeWatchWs()
    const items = watchlist.filter((i) => i.venue !== 'coinbase').slice(0, 15)
    if (!items.length) return
    const poll = async () => {
      const tickers = await Promise.allSettled(items.map((i) => PROVIDERS[i.venue].getTicker?.(i.symbol) ?? Promise.resolve(null)))
      for (const t of tickers) if (t.status === 'fulfilled' && t.value) this.emit({ type: 'ticker', ticker: t.value })
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 20000))
  }

  private startBookPolling(req: SubscribeRequest) {
    const poll = async () => {
      if (this.active?.symbol !== req.symbol || this.active?.venue !== 'coinbase') return
      try {
        const book = await PROVIDERS.coinbase.getBook(req.symbol)
        if (book) this.emit({ type: 'book', venue: 'coinbase', symbol: req.symbol, book })
      } catch { /* depth snapshot is best-effort */ }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 2000))
  }

  /* --------------------------- Kraken polling --------------------------- */

  private startKrakenPolling(req: SubscribeRequest) {
    this.status('kraken', 'polling', 'REST polling · 3s')
    const poll = async () => {
      if (this.active?.symbol !== req.symbol) return
      try {
        const t = await PROVIDERS.kraken.getTicker(req.symbol)
        if (t) this.emit({ type: 'ticker', ticker: t })
      } catch (e) { this.status('kraken', 'error', e instanceof Error ? e.message : 'Ticker failed') }

      try {
        const trades = await PROVIDERS.kraken.getTrades(req.symbol, this.lastTradeId)
        if (trades.length) {
          this.lastTradeId = trades[0].id
          this.emit({ type: 'trade', venue: 'kraken', symbol: req.symbol, trades })
          for (const trade of [...trades].reverse()) {
            this.applyTickToCandle(trade.price, trade.size, trade.time, req.timeframe, 'kraken', req.symbol)
          }
        }
      } catch { /* trades are best-effort */ }

      try {
        const book = await PROVIDERS.kraken.getBook(req.symbol)
        if (book) this.emit({ type: 'book', venue: 'kraken', symbol: req.symbol, book })
      } catch { /* book is best-effort */ }

      try {
        const candles = await PROVIDERS.kraken.getCandles(req.symbol, req.timeframe, 2)
        const last = candles.at(-1)
        if (last) this.emit({ type: 'candle', venue: 'kraken', symbol: req.symbol, timeframe: req.timeframe, candle: last })
      } catch { /* candle is best-effort */ }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 3000))
  }

  /* --------------------------- Yahoo polling ---------------------------- */

  private startYahooPolling(req: SubscribeRequest) {
    this.status('yahoo', 'polling', 'REST polling · 15s · exchange-delayed')
    const poll = async () => {
      if (this.active?.symbol !== req.symbol) return
      try {
        const t = await PROVIDERS.yahoo.getTicker(req.symbol)
        if (t) {
          this.emit({ type: 'ticker', ticker: t })
          if (this.currentCandle) {
            const c = { ...this.currentCandle }
            c.close = t.price
            c.high = Math.max(c.high, t.price)
            c.low = Math.min(c.low, t.price)
            this.emit({ type: 'candle', venue: 'yahoo', symbol: req.symbol, timeframe: req.timeframe, candle: c })
            this.currentCandle = c
          }
        }
      } catch (e) { this.status('yahoo', 'error', e instanceof Error ? e.message : 'Quote failed') }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 15000))
  }

  /* ------------------------ OANDA practice stream ---------------------- */

  private async startOandaStream(req: SubscribeRequest) {
    const creds = getOandaCredentials()
    if (!creds) {
      this.status('oanda', 'error', 'Add an OANDA practice API token in Settings to use this feed.')
      throw new Error('OANDA practice credentials are not configured.')
    }
    try {
      const seed = await PROVIDERS.oanda.getCandles(req.symbol, req.timeframe, 3)
      this.currentCandle = seed.at(-1) ?? null
    } catch { this.currentCandle = null }

    const controller = new AbortController()
    this.oandaStreamAbort = controller
    this.status('oanda', 'live', 'OANDA practice · streaming mid prices')
    const url = `${OANDA_STREAM_BASE}/v3/accounts/${creds.accountId}/pricing/stream?instruments=${encodeURIComponent(req.symbol)}`
    try {
      const res = await fetch(url, { headers: oandaHeaders(), signal: controller.signal })
      if (!res.ok || !res.body) throw new Error(`OANDA pricing stream failed (HTTP ${res.status})`)
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.trim()) continue
          let msg: Record<string, unknown>
          try { msg = JSON.parse(line) } catch { continue }
          if (msg.type !== 'PRICE' || msg.instrument !== req.symbol) continue
          const bid = Number((msg.bids as { price: string }[] | undefined)?.[0]?.price ?? msg.closeoutBid)
          const ask = Number((msg.asks as { price: string }[] | undefined)?.[0]?.price ?? msg.closeoutAsk)
          if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue
          const price = (bid + ask) / 2
          const ts = msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000
          this.emit({
            type: 'ticker',
            ticker: { symbol: req.symbol, venue: 'oanda', price, change: 0, changePct: 0, volume: 0, bid, ask, ts },
          })
          this.applyTickToCandle(price, 0, ts, req.timeframe, 'oanda', req.symbol)
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err)
        this.status('oanda', 'error', message)
        this.emit({ type: 'error', venue: 'oanda', message })
      }
    } finally {
      if (this.oandaStreamAbort === controller) this.oandaStreamAbort = null
    }
    if (!controller.signal.aborted && this.destroyed === false && this.active?.venue === 'oanda') {
      setTimeout(() => {
        if (!this.destroyed && this.active?.venue === 'oanda') void this.startOandaStream(req)
      }, 3000)
    }
  }

  /* -------------------------- Spot metals ------------------------------ */

  private startMetalsPolling(req: SubscribeRequest) {
    this.status('metals', 'polling', 'Swissquote spot quotes · 2s · session-derived candles')
    const poll = async () => {
      if (this.active?.symbol !== req.symbol || this.active?.venue !== 'metals') return
      const updates = await pollMetalsQuotes([req.symbol])
      for (const u of updates) {
        this.emit({ type: 'ticker', ticker: u.ticker })
        this.emit({ type: 'candle', venue: 'metals', symbol: req.symbol, timeframe: req.timeframe, candle: u.candle })
        this.currentCandle = u.candle
      }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 2000))
  }

  /* --------------------------- Candle assembly -------------------------- */

  private applyTickToCandle(price: number, size: number, time: number, timeframe: string, venue: VenueId, symbol: string) {
    const bucket = bucketStart(time, timeframe)
    if (!this.currentCandle) {
      this.currentCandle = { time: bucket, open: price, high: price, low: price, close: price, volume: size }
    } else if (bucket > this.currentCandle.time) {
      const finished = this.currentCandle
      this.currentCandle = { time: bucket, open: finished.close, high: price, low: price, close: price, volume: size }
      this.emit({ type: 'candle', venue, symbol, timeframe, candle: finished })
    } else {
      const c = this.currentCandle
      c.high = Math.max(c.high, price)
      c.low = Math.min(c.low, price)
      c.close = price
      c.volume += size
    }
    if (this.candleTimer) return
    this.candleTimer = setTimeout(() => {
      this.candleTimer = null
      if (this.currentCandle) {
        this.emit({ type: 'candle', venue, symbol, timeframe, candle: { ...this.currentCandle } })
      }
    }, 180)
  }
}

export const marketHub = new MarketHub()
import type { Candle, FeedEvent, Instrument, SubscribeRequest, Ticker, Trade, VenueId } from '../shared/types'
import { bucketStart } from '../shared/timeframes'
import { PROVIDERS } from './providers'
import { pollMetalsQuotes } from './providers-extra'
import { OANDA_STREAM_BASE, getOandaCredentials, oandaHeaders } from './oanda'

type Listener = (event: FeedEvent) => void

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class MarketHub {
  private listeners = new Set<Listener>()
  private active: SubscribeRequest | null = null
  private ws: WebSocket | null = null
  private watchWs: WebSocket | null = null
  private pollTimers: NodeJS.Timeout[] = []
  private currentCandle: Candle | null = null
  private candleTimer: NodeJS.Timeout | null = null
  private lastTradeId: string | number | undefined
  private reconnectAttempt = 0
  private oandaStreamAbort: AbortController | null = null
  private destroyed = false

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(event: FeedEvent) {
    for (const l of this.listeners) {
      try { l(event) } catch { /* a broken listener must not stop the feed */ }
    }
  }

  private status(venue: VenueId, state: 'connecting' | 'live' | 'polling' | 'error', message: string) {
    this.emit({ type: 'status', venue, state, message })
  }

  async getCandles(req: { venue: VenueId; symbol: string; timeframe: string; limit: number }): Promise<Candle[]> {
    const provider = PROVIDERS[req.venue]
    return provider.getCandles(req.symbol, req.timeframe, Math.min(req.limit, 2000))
  }

  async getInstruments(venue: VenueId): Promise<Instrument[]> {
    return PROVIDERS[venue].instruments()
  }

  async search(query: string): Promise<Instrument[]> {
    const results = await Promise.allSettled([
      PROVIDERS.coinbase.search(query),
      PROVIDERS.kraken.search(query),
      PROVIDERS.yahoo.search(query),
      PROVIDERS.oanda.search(query),
      PROVIDERS.metals.search(query),
    ])
    const seen = new Set<string>()
    const out: Instrument[] = []
    for (const r of results) {
      if (r.status !== 'fulfilled') continue
      for (const item of r.value) {
        const key = `${item.venue}:${item.symbol}`
        if (!seen.has(key)) { seen.add(key); out.push(item) }
      }
    }
    return out.slice(0, 40)
  }

  async subscribe(req: SubscribeRequest): Promise<void> {
    this.active = req
    this.reconnectAttempt = 0
    this.stopFeeds()
    this.status(req.venue, 'connecting', `Connecting to ${PROVIDERS[req.venue].label}…`)
    try {
      if (req.venue === 'coinbase') {
        const seed = await PROVIDERS.coinbase.getCandles(req.symbol, req.timeframe, 3)
        this.currentCandle = seed.at(-1) ?? null
        await this.connectCoinbase(req)
      } else if (req.venue === 'kraken') {
        this.startKrakenPolling(req)
      } else if (req.venue === 'yahoo') {
        const seed = await PROVIDERS.yahoo.getCandles(req.symbol, req.timeframe, 3)
        this.currentCandle = seed.at(-1) ?? null
        this.startYahooPolling(req)
      } else if (req.venue === 'oanda') {
        void this.startOandaStream(req).catch(() => {})
      } else if (req.venue === 'metals') {
        this.startMetalsPolling(req)
      } else {
        this.status(req.venue, 'polling', 'Local dataset loaded')
      }
      this.startWatchlistPolling(req.watchlist)
    } catch (err) {
      this.status(req.venue, 'error', err instanceof Error ? err.message : String(err))
      this.emit({ type: 'error', venue: req.venue, message: err instanceof Error ? err.message : String(err) })
    }
  }

  unsubscribe(): void {
    this.active = null
    this.stopFeeds()
  }

  destroy(): void {
    this.destroyed = true
    this.stopFeeds()
    this.listeners.clear()
  }

  private stopFeeds() {
    this.closeWatchWs()
    if (this.ws) {
      const ws = this.ws
      this.ws = null
      try { ws.close() } catch { /* already closed */ }
    }
    for (const t of this.pollTimers) clearInterval(t)
    this.pollTimers = []
    if (this.oandaStreamAbort) { this.oandaStreamAbort.abort(); this.oandaStreamAbort = null }
    if (this.candleTimer) { clearTimeout(this.candleTimer); this.candleTimer = null }
    this.currentCandle = null
    this.lastTradeId = undefined
  }

  /* ----------------------------- Coinbase WS ---------------------------- */

  private async connectCoinbase(req: SubscribeRequest) {
    const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com')
    this.ws = ws
    const watch = req.watchlist.filter((i) => i.venue === 'coinbase').map((i) => i.symbol)
    const products = [...new Set([req.symbol, ...watch])].slice(0, 50)

    ws.onopen = () => {
      this.reconnectAttempt = 0
      ws.send(JSON.stringify({
        type: 'subscribe',
        product_ids: [req.symbol],
        channels: ['ticker', 'matches'],
      }))
      const others = products.filter((p) => p !== req.symbol)
      if (others.length) ws.send(JSON.stringify({ type: 'subscribe', product_ids: others, channels: ['ticker'] }))
      this.status('coinbase', 'live', 'WebSocket tick + tape · depth polled 2s')
      this.startBookPolling(req)
    }

    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(String(ev.data)) } catch { return }
      const type = String(msg.type ?? '')

      if (type === 'ticker') {
        const symbol = String(msg.product_id)
        const price = Number(msg.price)
        if (!Number.isFinite(price)) return
        const open = Number(msg.open_24h) || price
        const ticker: Ticker = {
          symbol, venue: 'coinbase', price,
          change: price - open,
          changePct: open ? ((price - open) / open) * 100 : 0,
          volume: Number(msg.volume_24h ?? 0),
          high: Number(msg.high_24h) || undefined,
          low: Number(msg.low_24h) || undefined,
          bid: Number(msg.best_bid) || undefined,
          ask: Number(msg.best_ask) || undefined,
          ts: msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000,
        }
        this.emit({ type: 'ticker', ticker })
      }

      if (type === 'match' && msg.product_id === req.symbol) {
        const trade: Trade = {
          id: String(msg.trade_id), price: Number(msg.price), size: Number(msg.size),
          side: msg.side === 'buy' ? 'buy' : 'sell',
          time: msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000,
        }
        this.emit({ type: 'trade', venue: 'coinbase', symbol: req.symbol, trades: [trade] })
        this.applyTickToCandle(trade.price, trade.size, trade.time, req.timeframe, 'coinbase', req.symbol)
      }

      if (msg.product_id === req.symbol && (type === 'snapshot' || type === 'l2update')) {
        this.handleCoinbaseBook(msg, req)
      }
    }

    ws.onclose = () => {
      if (this.ws !== ws || this.destroyed || this.active?.symbol !== req.symbol) return
      this.status('coinbase', 'connecting', 'Reconnecting…')
      const delay = Math.min(1000 * 2 ** this.reconnectAttempt++, 15000)
      setTimeout(() => {
        if (this.destroyed || this.active?.symbol !== req.symbol) return
        void this.connectCoinbase(req)
      }, delay)
    }

    ws.onerror = () => this.status('coinbase', 'error', 'WebSocket error — retrying')
  }

  private bookState: { bids: Map<string, number>; asks: Map<string, number> } = { bids: new Map(), asks: new Map() }
  private bookTimerOut: NodeJS.Timeout | null = null

  private handleCoinbaseBook(msg: Record<string, unknown>, req: SubscribeRequest) {
    if (msg.type === 'snapshot') {
      this.bookState.bids.clear()
      this.bookState.asks.clear()
      for (const row of (msg.bids as [string, string][]) ?? []) this.bookState.bids.set(row[0], Number(row[1]))
      for (const row of (msg.asks as [string, string][]) ?? []) this.bookState.asks.set(row[0], Number(row[1]))
    } else if (msg.type === 'l2update') {
      for (const change of (msg.changes as [string, string, string][]) ?? []) {
        const [side, price, size] = change
        const map = side === 'buy' ? this.bookState.bids : this.bookState.asks
        if (Number(size) === 0) map.delete(price)
        else map.set(price, Number(size))
      }
    }
    if (this.bookTimerOut) return
    this.bookTimerOut = setTimeout(() => {
      this.bookTimerOut = null
      const toLevels = (map: Map<string, number>) => [...map.entries()]
        .map(([price, size]) => ({ price: Number(price), size, orders: 1 }))
        .sort((a, b) => b.price - a.price)
      const bids = toLevels(this.bookState.bids).slice(0, 25)
      const asks = toLevels(this.bookState.asks).sort((a, b) => a.price - b.price).slice(0, 25)
      this.emit({ type: 'book', venue: 'coinbase', symbol: req.symbol, book: { bids, asks, ts: Date.now() / 1000 } })
    }, 150)
  }

  private closeWatchWs() {
    if (!this.watchWs) return
    const ws = this.watchWs
    this.watchWs = null
    try { ws.close() } catch { /* already closed */ }
  }

  private connectWatchWs(products: string[]) {
    if (this.watchWs) return
    const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com')
    this.watchWs = ws
    ws.onopen = () => ws.send(JSON.stringify({ type: 'subscribe', product_ids: products, channels: ['ticker'] }))
    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>
      try { msg = JSON.parse(String(ev.data)) } catch { return }
      if (msg.type !== 'ticker') return
      const price = Number(msg.price)
      if (!Number.isFinite(price)) return
      const open = Number(msg.open_24h) || price
      this.emit({
        type: 'ticker',
        ticker: {
          symbol: String(msg.product_id), venue: 'coinbase', price,
          change: price - open,
          changePct: open ? ((price - open) / open) * 100 : 0,
          volume: Number(msg.volume_24h ?? 0),
          high: Number(msg.high_24h) || undefined,
          low: Number(msg.low_24h) || undefined,
          bid: Number(msg.best_bid) || undefined,
          ask: Number(msg.best_ask) || undefined,
          ts: msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000,
        },
      })
    }
    ws.onclose = () => {
      if (this.watchWs !== ws || this.destroyed) return
      this.watchWs = null
      setTimeout(() => {
        if (!this.destroyed && this.active?.venue !== 'coinbase') this.connectWatchWs(products)
      }, 3000)
    }
  }

  private startWatchlistPolling(watchlist: Instrument[]) {
    const cbSymbols = watchlist.filter((i) => i.venue === 'coinbase').slice(0, 25).map((i) => i.symbol)
    if (this.active?.venue !== 'coinbase' && cbSymbols.length) this.connectWatchWs(cbSymbols)
    else this.closeWatchWs()
    const items = watchlist.filter((i) => i.venue !== 'coinbase').slice(0, 15)
    if (!items.length) return
    const poll = async () => {
      const tickers = await Promise.allSettled(items.map((i) => PROVIDERS[i.venue].getTicker?.(i.symbol) ?? Promise.resolve(null)))
      for (const t of tickers) if (t.status === 'fulfilled' && t.value) this.emit({ type: 'ticker', ticker: t.value })
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 20000))
  }

  private startBookPolling(req: SubscribeRequest) {
    const poll = async () => {
      if (this.active?.symbol !== req.symbol || this.active?.venue !== 'coinbase') return
      try {
        const book = await PROVIDERS.coinbase.getBook(req.symbol)
        if (book) this.emit({ type: 'book', venue: 'coinbase', symbol: req.symbol, book })
      } catch { /* depth snapshot is best-effort */ }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 2000))
  }

  /* --------------------------- Kraken polling --------------------------- */

  private startKrakenPolling(req: SubscribeRequest) {
    this.status('kraken', 'polling', 'REST polling · 3s')
    const poll = async () => {
      if (this.active?.symbol !== req.symbol) return
      try {
        const t = await PROVIDERS.kraken.getTicker(req.symbol)
        if (t) this.emit({ type: 'ticker', ticker: t })
      } catch (e) { this.status('kraken', 'error', e instanceof Error ? e.message : 'Ticker failed') }

      try {
        const trades = await PROVIDERS.kraken.getTrades(req.symbol, this.lastTradeId)
        if (trades.length) {
          this.lastTradeId = trades[0].id
          this.emit({ type: 'trade', venue: 'kraken', symbol: req.symbol, trades })
          for (const trade of [...trades].reverse()) {
            this.applyTickToCandle(trade.price, trade.size, trade.time, req.timeframe, 'kraken', req.symbol)
          }
        }
      } catch { /* trades are best-effort */ }

      try {
        const book = await PROVIDERS.kraken.getBook(req.symbol)
        if (book) this.emit({ type: 'book', venue: 'kraken', symbol: req.symbol, book })
      } catch { /* book is best-effort */ }

      try {
        const candles = await PROVIDERS.kraken.getCandles(req.symbol, req.timeframe, 2)
        const last = candles.at(-1)
        if (last) this.emit({ type: 'candle', venue: 'kraken', symbol: req.symbol, timeframe: req.timeframe, candle: last })
      } catch { /* candle is best-effort */ }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 3000))
  }

  /* --------------------------- Yahoo polling ---------------------------- */

  private startYahooPolling(req: SubscribeRequest) {
    this.status('yahoo', 'polling', 'REST polling · 15s · exchange-delayed')
    const poll = async () => {
      if (this.active?.symbol !== req.symbol) return
      try {
        const t = await PROVIDERS.yahoo.getTicker(req.symbol)
        if (t) {
          this.emit({ type: 'ticker', ticker: t })
          if (this.currentCandle) {
            const c = { ...this.currentCandle }
            c.close = t.price
            c.high = Math.max(c.high, t.price)
            c.low = Math.min(c.low, t.price)
            this.emit({ type: 'candle', venue: 'yahoo', symbol: req.symbol, timeframe: req.timeframe, candle: c })
            this.currentCandle = c
          }
        }
      } catch (e) { this.status('yahoo', 'error', e instanceof Error ? e.message : 'Quote failed') }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 15000))
  }

  /* ------------------------ OANDA practice stream ---------------------- */

  private async startOandaStream(req: SubscribeRequest) {
    const creds = getOandaCredentials()
    if (!creds) {
      this.status('oanda', 'error', 'Add an OANDA practice API token in Settings to use this feed.')
      throw new Error('OANDA practice credentials are not configured.')
    }
    try {
      const seed = await PROVIDERS.oanda.getCandles(req.symbol, req.timeframe, 3)
      this.currentCandle = seed.at(-1) ?? null
    } catch { this.currentCandle = null }

    const controller = new AbortController()
    this.oandaStreamAbort = controller
    this.status('oanda', 'live', 'OANDA practice · streaming mid prices')
    const url = `${OANDA_STREAM_BASE}/v3/accounts/${creds.accountId}/pricing/stream?instruments=${encodeURIComponent(req.symbol)}`
    try {
      const res = await fetch(url, { headers: oandaHeaders(), signal: controller.signal })
      if (!res.ok || !res.body) throw new Error(`OANDA pricing stream failed (HTTP ${res.status})`)
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.trim()) continue
          let msg: Record<string, unknown>
          try { msg = JSON.parse(line) } catch { continue }
          if (msg.type !== 'PRICE' || msg.instrument !== req.symbol) continue
          const bid = Number((msg.bids as { price: string }[] | undefined)?.[0]?.price ?? msg.closeoutBid)
          const ask = Number((msg.asks as { price: string }[] | undefined)?.[0]?.price ?? msg.closeoutAsk)
          if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue
          const price = (bid + ask) / 2
          const ts = msg.time ? Date.parse(String(msg.time)) / 1000 : Date.now() / 1000
          this.emit({
            type: 'ticker',
            ticker: { symbol: req.symbol, venue: 'oanda', price, change: 0, changePct: 0, volume: 0, bid, ask, ts },
          })
          this.applyTickToCandle(price, 0, ts, req.timeframe, 'oanda', req.symbol)
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err)
        this.status('oanda', 'error', message)
        this.emit({ type: 'error', venue: 'oanda', message })
      }
    } finally {
      if (this.oandaStreamAbort === controller) this.oandaStreamAbort = null
    }
    if (!controller.signal.aborted && this.destroyed === false && this.active?.venue === 'oanda') {
      setTimeout(() => {
        if (!this.destroyed && this.active?.venue === 'oanda') void this.startOandaStream(req)
      }, 3000)
    }
  }

  /* -------------------------- Spot metals ------------------------------ */

  private startMetalsPolling(req: SubscribeRequest) {
    this.status('metals', 'polling', 'Swissquote spot quotes · 2s · session-derived candles')
    const poll = async () => {
      if (this.active?.symbol !== req.symbol || this.active?.venue !== 'metals') return
      const updates = await pollMetalsQuotes([req.symbol])
      for (const u of updates) {
        this.emit({ type: 'ticker', ticker: u.ticker })
        this.emit({ type: 'candle', venue: 'metals', symbol: req.symbol, timeframe: req.timeframe, candle: u.candle })
        this.currentCandle = u.candle
      }
    }
    void poll()
    this.pollTimers.push(setInterval(() => void poll(), 2000))
  }

  /* --------------------------- Candle assembly -------------------------- */

  private applyTickToCandle(price: number, size: number, time: number, timeframe: string, venue: VenueId, symbol: string) {
    const bucket = bucketStart(time, timeframe)
    if (!this.currentCandle) {
      this.currentCandle = { time: bucket, open: price, high: price, low: price, close: price, volume: size }
    } else if (bucket > this.currentCandle.time) {
      const finished = this.currentCandle
      this.currentCandle = { time: bucket, open: finished.close, high: price, low: price, close: price, volume: size }
      this.emit({ type: 'candle', venue, symbol, timeframe, candle: finished })
    } else {
      const c = this.currentCandle
      c.high = Math.max(c.high, price)
      c.low = Math.min(c.low, price)
      c.close = price
      c.volume += size
    }
    if (this.candleTimer) return
    this.candleTimer = setTimeout(() => {
      this.candleTimer = null
      if (this.currentCandle) {
        this.emit({ type: 'candle', venue, symbol, timeframe, candle: { ...this.currentCandle } })
      }
    }, 180)
  }
}

export const marketHub = new MarketHub()
