export type VenueId = 'coinbase' | 'kraken' | 'yahoo' | 'local' | 'oanda' | 'metals' | 'syntrix'

export type AssetClass =
  | 'crypto'
  | 'stock'
  | 'etf'
  | 'forex'
  | 'index'
  | 'futures'
  | 'commodity'
  | 'bond'
  | 'other'

export interface Instrument {
  symbol: string
  name: string
  venue: VenueId
  assetClass: AssetClass
  exchange?: string
  precision?: number
  tickSize?: number
  family?: string
}

export interface SyntXSymbol {
  symbol: string
  description: string
  family: string
  digits: number
  point: number
  tickSize: number
  volumeMin: number
  volumeStep: number
  volumeMax: number
  bid: number
  ask: number
  last: number
  change: number
  changePct: number
  spread: number
  sessionOpen: number
  tradeMode: number
  contractSize: number
  tickValue: number
}

export type SyntXReason = 'ready' | 'no-syntx' | 'setup' | 'error'

export interface SyntXStatus {
  ok: boolean
  reason: SyntXReason
  message: string
  error?: string
  terminal: { name: string; build: number; connected: boolean; server: string; dataPath: string } | null
  account: { login: number | null; server: string; tradeMode: number | null; leverage: number | null; balance: number; currency: string } | null
  symbolCount: number
  syntCount: number
}

export interface Candle {
  time: number // unix seconds, UTC
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface Trade {
  id: string | number
  price: number
  size: number
  side: 'buy' | 'sell'
  time: number // unix seconds
}

export interface BookLevel {
  price: number
  size: number
  orders: number
}

export interface OrderBook {
  bids: BookLevel[]
  asks: BookLevel[]
  ts: number
}

export interface Ticker {
  symbol: string
  venue: VenueId
  price: number
  changePct: number
  change: number
  volume: number
  high?: number
  low?: number
  bid?: number
  ask?: number
  ts: number
}

export interface CandleRequest {
  venue: VenueId
  symbol: string
  timeframe: string
  limit: number
}

export interface SubscribeRequest {
  venue: VenueId
  symbol: string
  timeframe: string
  watchlist: Instrument[]
}

export type FeedEvent =
  | { type: 'status'; venue: VenueId; state: 'connecting' | 'live' | 'polling' | 'error'; message: string }
  | { type: 'ticker'; ticker: Ticker }
  | { type: 'trade'; venue: VenueId; symbol: string; trades: Trade[] }
  | { type: 'book'; venue: VenueId; symbol: string; book: OrderBook }
  | { type: 'candle'; venue: VenueId; symbol: string; timeframe: string; candle: Candle }
  | { type: 'error'; venue: VenueId; message: string }

export interface Alert {
  id: string
  symbol: string
  venue: VenueId
  direction: 'above' | 'below'
  price: number
  createdAt: number
  triggeredAt?: number
  active: boolean
}

export interface JournalEntry {
  id: string
  symbol: string
  side: 'long' | 'short'
  entry: number
  exit: number
  size: number
  pnl: number
  tags: string
  note: string
  createdAt: number
}

export type DrawingType = 'trend' | 'hline' | 'vline' | 'ray' | 'arrow' | 'fib' | 'rect' | 'measure' | 'text'

export interface PineScript {
  id: string
  name: string
  code: string
  createdAt: number
  updatedAt: number
}

export type OptionsVenue = 'nasdaq' | 'okx'

export interface OptionContract {
  symbol: string
  side: 'call' | 'put'
  strike: number
  expiry: string
  bid: number
  ask: number
  last: number
  volume: number
  openInterest: number
  iv?: number
  delta?: number
  gamma?: number
  theta?: number
  vega?: number
}

export interface OptionExpiry { value: string; label: string }

export interface OptionChain {
  venue: OptionsVenue
  underlying: string
  expiry: string
  spot: number
  contracts: OptionContract[]
  ts: number
  note: string
}

export interface Drawing {
  id: string
  type: DrawingType
  points: { time: number; price: number }[]
  color: string
  label?: string
}
