import { create } from 'zustand'
import type { Alert, Candle, Drawing, FeedEvent, Instrument, JournalEntry, OrderBook, PineScript, Ticker, Trade, VenueId } from '../../shared/types'
import { availableTimeframes } from '../../shared/timeframes'
import { uid } from './lib/format'
import { DEFAULT_SCRIPT, INDICATOR_TYPES, isOscillator, type IndicatorConfig, type IndicatorType } from './lib/indicators'
import { PINE_EXAMPLES } from './lib/pine'

const STORAGE_KEY = 'axiom.workspace.v2'

export const DEFAULT_INSTRUMENT: Instrument = {
  symbol: 'BTC-USD', name: 'Bitcoin / US Dollar', venue: 'coinbase',
  assetClass: 'crypto', exchange: 'Coinbase', precision: 2,
}

export const DEFAULT_WATCHLIST: Instrument[] = [
  DEFAULT_INSTRUMENT,
  { symbol: 'ETH-USD', name: 'Ethereum / US Dollar', venue: 'coinbase', assetClass: 'crypto', exchange: 'Coinbase', precision: 2 },
  { symbol: 'SOL-USD', name: 'Solana / US Dollar', venue: 'coinbase', assetClass: 'crypto', exchange: 'Coinbase', precision: 2 },
  { symbol: 'XRP-USD', name: 'XRP / US Dollar', venue: 'coinbase', assetClass: 'crypto', exchange: 'Coinbase', precision: 4 },
  { symbol: 'AAPL', name: 'Apple Inc.', venue: 'yahoo', assetClass: 'stock', exchange: 'NasdaqGS', precision: 2 },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', venue: 'yahoo', assetClass: 'stock', exchange: 'NasdaqGS', precision: 2 },
  { symbol: 'XAU/USD', name: 'Gold Spot', venue: 'metals', assetClass: 'commodity', exchange: 'Swissquote', precision: 2 },
  { symbol: 'XAG/USD', name: 'Silver Spot', venue: 'metals', assetClass: 'commodity', exchange: 'Swissquote', precision: 3 },
  { symbol: 'GC=F', name: 'Gold Futures', venue: 'yahoo', assetClass: 'commodity', exchange: 'COMEX', precision: 2 },
  { symbol: '^GSPC', name: 'S&P 500', venue: 'yahoo', assetClass: 'index', exchange: 'SNP', precision: 2 },
  { symbol: '^NDX', name: 'Nasdaq 100', venue: 'yahoo', assetClass: 'index', exchange: 'Nasdaq', precision: 2 },
  { symbol: 'ES=F', name: 'S&P 500 Futures', venue: 'yahoo', assetClass: 'futures', exchange: 'CME', precision: 2 },
  { symbol: 'EURUSD=X', name: 'EUR / USD', venue: 'yahoo', assetClass: 'forex', exchange: 'CCY', precision: 5 },
]

const INDICATOR_COLORS = ['#22d3ee', '#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#60a5fa', '#fb7185', '#4ade80']

export interface Toast { id: string; text: string; kind: 'info' | 'success' | 'error' }

export interface FeedStatus { venue: VenueId; state: 'connecting' | 'live' | 'polling' | 'error'; message: string }

export interface AppState {
  venue: VenueId
  symbol: string
  instrument: Instrument
  timeframe: string
  candles: Candle[]
  trades: Trade[]
  book: OrderBook | null
  tickers: Record<string, Ticker>
  status: FeedStatus
  watchlist: Instrument[]
  alerts: Alert[]
  journal: JournalEntry[]
  indicators: IndicatorConfig[]
  drawings: Drawing[]
  pineScripts: PineScript[]
  activePine: string[]
  panels: Record<string, boolean>
  accent: string
  script: string
  precision: number
  tool: 'cursor' | 'trend' | 'hline' | 'vline' | 'ray' | 'arrow' | 'fib' | 'rect' | 'measure' | 'text'
  toolsOpen: boolean
  optionsOpen: boolean
  syntrixOpen: boolean
  replay: { active: boolean; playing: boolean; index: number; speed: number }
  toasts: Toast[]
  loading: boolean
  error: string | null
  paletteOpen: boolean
  paletteMode: 'select' | 'watchlist'
  settingsOpen: boolean
  chartType: 'candles' | 'line' | 'area' | 'bars' | 'hollow'

  init: () => Promise<void>
  selectInstrument: (inst: Instrument) => Promise<void>
  setTimeframe: (tf: string) => Promise<void>
  setChartType: (type: AppState['chartType']) => void
  setTool: (tool: AppState['tool']) => void
  setPrecision: (p: number) => void
  setAccent: (a: string) => void
  togglePanel: (key: string) => void
  addWatchlist: (inst: Instrument) => void
  removeWatchlist: (venue: VenueId, symbol: string) => void
  addAlert: (direction: 'above' | 'below', price: number) => void
  removeAlert: (id: string) => void
  addJournal: (entry: Omit<JournalEntry, 'id' | 'createdAt'>) => void
  removeJournal: (id: string) => void
  addIndicator: (type: IndicatorType) => void
  removeIndicator: (id: string) => void
  toggleIndicator: (id: string) => void
  updateIndicator: (id: string, patch: Partial<IndicatorConfig>) => void
  setScript: (script: string) => void
  addDrawing: (d: Drawing) => void
  clearDrawings: () => void
  savePine: (id: string | null, name: string, code: string) => string
  deletePine: (id: string) => void
  togglePine: (id: string) => void
  setReplay: (patch: Partial<AppState['replay']>) => void
  toast: (text: string, kind?: Toast['kind']) => void
  dismissToast: (id: string) => void
  setPalette: (open: boolean, mode?: 'select' | 'watchlist') => void
  setSettings: (open: boolean) => void
  setTools: (open: boolean) => void
  setOptions: (open: boolean) => void
  setSyntrix: (open: boolean) => void
  exportWorkspace: () => Promise<void>
  importWorkspace: () => Promise<void>
}

function persistedState(): Partial<AppState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) as Partial<AppState> : {}
  } catch { return {} }
}

const saved = persistedState()
let feedStarted = false
let requestSeq = 0
const tradeBuffer: Trade[] = []
let tradeFlush: NodeJS.Timeout | null = null

function keyOf(venue: VenueId, symbol: string) { return `${venue}:${symbol}` }

function rebalancePanes(configs: IndicatorConfig[]): IndicatorConfig[] {
  let pane = 1
  return configs.map((c) => isOscillator(c.type) ? { ...c, pane: pane++ } : { ...c, pane: 0 })
}

const defaults: AppState = {
  venue: DEFAULT_INSTRUMENT.venue,
  symbol: DEFAULT_INSTRUMENT.symbol,
  instrument: DEFAULT_INSTRUMENT,
  timeframe: '5m',
  candles: [], trades: [], book: null, tickers: {},
  status: { venue: 'coinbase', state: 'connecting', message: 'Starting…' },
  watchlist: DEFAULT_WATCHLIST,
  alerts: [], journal: [],
  indicators: [
    { id: uid(), type: 'EMA', period: 21, color: INDICATOR_COLORS[0], pane: 0, enabled: true },
    { id: uid(), type: 'VWAP', period: 20, color: INDICATOR_COLORS[2], pane: 0, enabled: true },
  ],
  drawings: [], pineScripts: [], activePine: [],
  panels: { watchlist: true, orderbook: true, tape: true, footprint: true, profile: false, journal: false, scripts: false, alerts: false },
  accent: '#22d3ee',
  script: DEFAULT_SCRIPT,
  precision: 2,
  tool: 'cursor', toolsOpen: false, optionsOpen: false, syntrixOpen: false,
  replay: { active: false, playing: false, index: 0, speed: 1 },
  toasts: [], loading: true, error: null,
  paletteOpen: false, paletteMode: 'select', settingsOpen: false, chartType: 'candles',
  init: async () => {}, selectInstrument: async () => {}, setTimeframe: async () => {},
  setChartType: () => {}, setTool: () => {}, setPrecision: () => {}, setAccent: () => {},
  togglePanel: () => {}, addWatchlist: () => {}, removeWatchlist: () => {},
  addAlert: () => {}, removeAlert: () => {}, addJournal: () => {}, removeJournal: () => {},
  addIndicator: () => {}, removeIndicator: () => {}, toggleIndicator: () => {}, updateIndicator: () => {},
  setScript: () => {}, addDrawing: () => {}, clearDrawings: () => {},
  savePine: () => '', deletePine: () => {}, togglePine: () => {},
  setReplay: () => {},
  toast: () => {}, dismissToast: () => {}, setPalette: () => {},  setSettings: () => {},  setTools: () => {}, setOptions: () => {}, setSyntrix: () => {},
  exportWorkspace: async () => {}, importWorkspace: async () => {},
}

export const useStore = create<AppState>((set, get) => ({
  ...defaults,
  ...saved,
  indicators: saved.indicators ?? defaults.indicators,
  watchlist: saved.watchlist ?? defaults.watchlist,
  panels: { ...defaults.panels, ...(saved.panels ?? {}) },

  init: async () => {
    if (feedStarted) return
    feedStarted = true
    if (!get().pineScripts.length) {
      const now = Date.now()
      set({
        pineScripts: Object.entries(PINE_EXAMPLES).map(([name, code], i) => ({
          id: `example-${i}`, name, code, createdAt: now, updatedAt: now,
        })),
      })
    }
    window.axiom.onFeed((event: FeedEvent) => {
      switch (event.type) {
        case 'status':
          set((s) => ({
            status: { venue: event.venue, state: event.state, message: event.message },
            error: event.state === 'error' ? s.error : null,
          }))
          break
        case 'ticker': {
          const t = event.ticker
          set((s) => ({ tickers: { ...s.tickers, [keyOf(t.venue, t.symbol)]: t } }))
          const state = get()
          for (const alert of state.alerts) {
            if (!alert.active || keyOf(alert.venue, alert.symbol) !== keyOf(t.venue, t.symbol)) continue
            const hit = alert.direction === 'above' ? t.price >= alert.price : t.price <= alert.price
            if (hit) {
              set((s) => ({
                alerts: s.alerts.map((a) => a.id === alert.id ? { ...a, active: false, triggeredAt: Date.now() } : a),
                toasts: [...s.toasts, { id: uid(), text: `${alert.symbol} crossed ${alert.direction} ${alert.price}`, kind: 'success' as const }].slice(-5),
              }))
              void window.axiom.notify('AXIOM Alert', `${alert.symbol} is ${alert.direction} ${alert.price}`)
            }
          }
          break
        }
        case 'trade':
          if (event.symbol === get().symbol && event.venue === get().venue) {
            tradeBuffer.push(...event.trades)
            if (!tradeFlush) {
              tradeFlush = setTimeout(() => {
                tradeFlush = null
                const batch = tradeBuffer.splice(0, 400)
                if (batch.length) set((s) => ({ trades: [...batch.reverse(), ...s.trades].slice(0, 400) }))
              }, 120)
            }
          }
          break
        case 'book':
          if (event.symbol === get().symbol && event.venue === get().venue) set({ book: event.book })
          break
        case 'candle':
          if (event.symbol === get().symbol && event.venue === get().venue && event.timeframe === get().timeframe) {
            set((s) => {
              const last = s.candles.at(-1)
              if (!last) return { candles: [event.candle] }
              if (event.candle.time === last.time) {
                const candles = s.candles.slice(0, -1)
                candles.push(event.candle)
                return { candles }
              }
              if (event.candle.time > last.time) return { candles: [...s.candles.slice(-1200), event.candle] }
              return s
            })
          }
          break
        case 'error':
          set({ error: event.message })
          break
      }
    })
    await get().selectInstrument(get().instrument)
  },

  selectInstrument: async (inst) => {
    const state = get()
    const validTf = availableTimeframes(inst.venue).some((t) => t.code === state.timeframe) ? state.timeframe : '5m'
    if (validTf !== state.timeframe) set({ timeframe: validTf })
    if (inst.venue === state.venue && inst.symbol === state.symbol && state.candles.length && validTf === state.timeframe) {
      await window.axiom.subscribe({ venue: inst.venue, symbol: inst.symbol, timeframe: validTf, watchlist: state.watchlist })
      return
    }
    set({ instrument: inst, venue: inst.venue, symbol: inst.symbol, loading: true, error: null, trades: [], book: null })
    const seq = ++requestSeq
    try {
      const candles = await window.axiom.getCandles({
        venue: inst.venue, symbol: inst.symbol, timeframe: get().timeframe, limit: 600,
      })
      if (seq !== requestSeq) return
      set({ candles, loading: false, replay: { active: false, playing: false, index: candles.length, speed: 1 } })
    } catch (err) {
      if (seq !== requestSeq) return
      set({ candles: [], loading: false, error: err instanceof Error ? err.message : String(err) })
    }
    await window.axiom.subscribe({
      venue: inst.venue, symbol: inst.symbol, timeframe: get().timeframe, watchlist: get().watchlist,
    })
  },

  setTimeframe: async (tf) => {
    const state = get()
    if (tf === state.timeframe) return
    set({ timeframe: tf, loading: true, replay: { active: false, playing: false, index: 0, speed: 1 } })
    const seq = ++requestSeq
    try {
      const candles = await window.axiom.getCandles({ venue: state.venue, symbol: state.symbol, timeframe: tf, limit: 600 })
      if (seq !== requestSeq) return
      set({ candles, loading: false, replay: { active: false, playing: false, index: candles.length, speed: 1 } })
    } catch (err) {
      if (seq !== requestSeq) return
      set({ candles: [], loading: false, error: err instanceof Error ? err.message : String(err) })
    }
    await window.axiom.subscribe({
      venue: get().venue, symbol: get().symbol, timeframe: tf, watchlist: get().watchlist,
    })
  },

  setChartType: (chartType) => set({ chartType }),
  setTool: (tool) => set({ tool }),
  setPrecision: (precision) => set({ precision }),
  setAccent: (accent) => {
    document.documentElement.style.setProperty('--accent', accent)
    set({ accent })
  },
  togglePanel: (key) => set((s) => ({ panels: { ...s.panels, [key]: !s.panels[key] } })),

  addWatchlist: (inst) => set((s) => {
    if (s.watchlist.some((i) => i.venue === inst.venue && i.symbol === inst.symbol)) return s
    const watchlist = [...s.watchlist, inst]
    void window.axiom.subscribe({ venue: s.venue, symbol: s.symbol, timeframe: s.timeframe, watchlist })
    return { watchlist }
  }),
  removeWatchlist: (venue, symbol) => set((s) => {
    const watchlist = s.watchlist.filter((i) => !(i.venue === venue && i.symbol === symbol))
    void window.axiom.subscribe({ venue: s.venue, symbol: s.symbol, timeframe: s.timeframe, watchlist })
    return { watchlist }
  }),

  addAlert: (direction, price) => {
    const { instrument } = get()
    set((s) => ({
      alerts: [...s.alerts, {
        id: uid(), symbol: instrument.symbol, venue: instrument.venue,
        direction, price, createdAt: Date.now(), active: true,
      }],
      toasts: [...s.toasts, { id: uid(), text: `Alert set: ${instrument.symbol} ${direction} ${price}`, kind: 'info' as const }].slice(-5),
    }))
  },
  removeAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),

  addJournal: (entry) => set((s) => ({
    journal: [{ ...entry, id: uid(), createdAt: Date.now() }, ...s.journal].slice(0, 500),
  })),
  removeJournal: (id) => set((s) => ({ journal: s.journal.filter((j) => j.id !== id) })),

  addIndicator: (type) => set((s) => {
    const cfg: IndicatorConfig = {
      id: uid(), type, period: type === 'RSI' ? 14 : type === 'MACD' ? 26 : 20,
      color: INDICATOR_COLORS[s.indicators.length % INDICATOR_COLORS.length],
      pane: 0, enabled: true, script: type === 'SCRIPT' ? s.script : undefined,
    }
    return { indicators: rebalancePanes([...s.indicators, cfg]) }
  }),
  removeIndicator: (id) => set((s) => ({ indicators: rebalancePanes(s.indicators.filter((i) => i.id !== id)) })),
  toggleIndicator: (id) => set((s) => ({
    indicators: rebalancePanes(s.indicators.map((i) => i.id === id ? { ...i, enabled: !i.enabled } : i)),
  })),
  updateIndicator: (id, patch) => set((s) => ({
    indicators: s.indicators.map((i) => i.id === id ? { ...i, ...patch } : i),
  })),
  setScript: (script) => {
    set({ script })
    set((s) => ({ indicators: s.indicators.map((i) => i.type === 'SCRIPT' ? { ...i, script } : i) }))
  },

  addDrawing: (d) => set((s) => ({ drawings: [...s.drawings, d].slice(-100) })),
  clearDrawings: () => set({ drawings: [] }),
  savePine: (id, name, code) => {
    const existing = id ? get().pineScripts.find((p) => p.id === id) : null
    const scriptId = existing?.id ?? uid()
    const now = Date.now()
    const script: PineScript = {
      id: scriptId, name: name.trim() || 'Untitled Pine', code,
      createdAt: existing?.createdAt ?? now, updatedAt: now,
    }
    set((s) => ({
      pineScripts: existing
        ? s.pineScripts.map((p) => p.id === scriptId ? script : p)
        : [...s.pineScripts, script],
    }))
    get().toast(`Saved "${script.name}" locally`, 'success')
    return scriptId
  },
  deletePine: (id) => set((s) => ({
    pineScripts: s.pineScripts.filter((p) => p.id !== id),
    activePine: s.activePine.filter((x) => x !== id),
  })),
  togglePine: (id) => set((s) => ({
    activePine: s.activePine.includes(id) ? s.activePine.filter((x) => x !== id) : [...s.activePine, id],
  })),
  setReplay: (patch) => set((s) => ({ replay: { ...s.replay, ...patch } })),
  toast: (text, kind = 'info') => set((s) => ({ toasts: [...s.toasts, { id: uid(), text, kind }].slice(-5) })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setPalette: (paletteOpen, mode = 'select') => set({ paletteOpen, paletteMode: mode }),
  setSettings: (settingsOpen) => set({ settingsOpen }),
  setTools: (toolsOpen) => set({ toolsOpen }),
  setOptions: (optionsOpen) => set({ optionsOpen }),
  setSyntrix: (syntrixOpen) => set({ syntrixOpen }),

  exportWorkspace: async () => {
    const s = get()
    const data = JSON.stringify({
      version: 1, instrument: s.instrument, timeframe: s.timeframe, watchlist: s.watchlist,
      alerts: s.alerts, journal: s.journal, indicators: s.indicators, drawings: s.drawings,
      pineScripts: s.pineScripts, activePine: s.activePine,
      panels: s.panels, accent: s.accent, script: s.script, precision: s.precision,
    }, null, 2)
    const path = await window.axiom.exportWorkspace(data)
    if (path) get().toast(`Workspace exported to ${path}`, 'success')
  },
  importWorkspace: async () => {
    const raw = await window.axiom.importWorkspace()
    if (!raw) return
    try {
      const data = JSON.parse(raw) as Partial<AppState>
      set({
        instrument: data.instrument ?? get().instrument,
        timeframe: data.timeframe ?? get().timeframe,
        watchlist: data.watchlist ?? get().watchlist,
        alerts: data.alerts ?? [], journal: data.journal ?? [],
        indicators: data.indicators ?? defaults.indicators,
        drawings: data.drawings ?? [], pineScripts: data.pineScripts ?? [], activePine: data.activePine ?? [],
        panels: { ...defaults.panels, ...(data.panels ?? {}) },
        accent: data.accent ?? defaults.accent, script: data.script ?? DEFAULT_SCRIPT,
        precision: data.precision ?? 2,
      })
      if (data.instrument) await get().selectInstrument(data.instrument)
      get().toast('Workspace imported', 'success')
    } catch { get().toast('Could not read that workspace file', 'error') }
  },
}))

let writeTimer: NodeJS.Timeout | null = null
useStore.subscribe((s) => {
  if (writeTimer) return
  writeTimer = setTimeout(() => {
    writeTimer = null
    const data: Partial<AppState> = {
      venue: s.venue, symbol: s.symbol, instrument: s.instrument, timeframe: s.timeframe,
      watchlist: s.watchlist, alerts: s.alerts, journal: s.journal, indicators: s.indicators,
      drawings: s.drawings, pineScripts: s.pineScripts, activePine: s.activePine,
      panels: s.panels, accent: s.accent, script: s.script, precision: s.precision,
    }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)) } catch { /* storage full or unavailable */ }
  }, 600)
})

document.documentElement.style.setProperty('--accent', useStore.getState().accent)

export { INDICATOR_TYPES }
