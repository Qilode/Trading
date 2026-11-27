import type { Candle } from '../../../shared/types'

export type IndicatorType = 'EMA' | 'SMA' | 'VWAP' | 'BB' | 'RSI' | 'MACD' | 'ATR' | 'SCRIPT'

export interface IndicatorConfig {
  id: string
  type: IndicatorType
  period: number
  color: string
  pane: number
  enabled: boolean
  script?: string
}

export interface IndicatorLine {
  key: string
  label: string
  pane: number
  kind: 'line' | 'histogram'
  color: string
  data: { time: number; value: number }[]
}

export const INDICATOR_TYPES: IndicatorType[] = ['EMA', 'SMA', 'VWAP', 'BB', 'RSI', 'MACD', 'ATR', 'SCRIPT']

export function isOscillator(type: IndicatorType): boolean {
  return type === 'RSI' || type === 'MACD' || type === 'ATR'
}

export const DEFAULT_SCRIPT = `(C() + S(20)) / 2`

function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    out.push(i >= period - 1 ? sum / period : null)
  }
  return out
}

function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  const k = 2 / (period + 1)
  let prev = 0
  for (let i = 0; i < values.length; i++) {
    if (i === 0) prev = values[i]
    else prev = values[i] * k + prev * (1 - k)
    out.push(i >= period - 1 ? prev : null)
  }
  return out
}

function rsi(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  let gain = 0, loss = 0
  for (let i = 0; i < values.length; i++) {
    if (i === 0) { out.push(null); continue }
    const diff = values[i] - values[i - 1]
    const up = Math.max(diff, 0), down = Math.max(-diff, 0)
    if (i <= period) {
      gain += up / period; loss += down / period
      out.push(i === period ? 100 - 100 / (1 + (loss ? gain / loss : 100)) : null)
    } else {
      gain = (gain * (period - 1) + up) / period
      loss = (loss * (period - 1) + down) / period
      out.push(100 - 100 / (1 + (loss ? gain / loss : 100)))
    }
  }
  return out
}

function atr(bars: Candle[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  let prev = 0
  for (let i = 0; i < bars.length; i++) {
    const tr = i === 0
      ? bars[i].high - bars[i].low
      : Math.max(
          bars[i].high - bars[i].low,
          Math.abs(bars[i].high - bars[i - 1].close),
          Math.abs(bars[i].low - bars[i - 1].close),
        )
    prev = i === 0 ? tr : (prev * (period - 1) + tr) / period
    out.push(i >= period - 1 ? prev : null)
  }
  return out
}

function vwap(bars: Candle[]): (number | null)[] {
  const out: (number | null)[] = []
  let pv = 0, vol = 0, day = ''
  for (const bar of bars) {
    const d = new Date(bar.time * 1000).toISOString().slice(0, 10)
    if (d !== day) { pv = 0; vol = 0; day = d }
    const typical = (bar.high + bar.low + bar.close) / 3
    pv += typical * bar.volume
    vol += bar.volume
    out.push(vol > 0 ? pv / vol : null)
  }
  return out
}

function points(bars: Candle[], values: (number | null)[]): { time: number; value: number }[] {
  const out: { time: number; value: number }[] = []
  for (let i = 0; i < bars.length; i++) {
    const v = values[i]
    if (v != null && Number.isFinite(v)) out.push({ time: bars[i].time, value: v })
  }
  return out
}

export function computeIndicators(bars: Candle[], configs: IndicatorConfig[]): IndicatorLine[] {
  const lines: IndicatorLine[] = []
  const closes = bars.map((b) => b.close)
  for (const cfg of configs) {
    if (!cfg.enabled) continue
    try {
      const p = Math.max(2, Math.floor(cfg.period))
      switch (cfg.type) {
        case 'SMA':
          lines.push({ key: cfg.id, label: `SMA ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, sma(closes, p)) })
          break
        case 'EMA':
          lines.push({ key: cfg.id, label: `EMA ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, ema(closes, p)) })
          break
        case 'VWAP':
          lines.push({ key: cfg.id, label: 'VWAP', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, vwap(bars)) })
          break
        case 'BB': {
          const mid = sma(closes, p)
          const upper: (number | null)[] = [], lower: (number | null)[] = []
          for (let i = 0; i < bars.length; i++) {
            if (mid[i] == null) { upper.push(null); lower.push(null); continue }
            let variance = 0
            for (let j = i - p + 1; j <= i; j++) variance += (closes[j] - (mid[i] as number)) ** 2
            const sd = Math.sqrt(variance / p)
            upper.push((mid[i] as number) + 2 * sd)
            lower.push((mid[i] as number) - 2 * sd)
          }
          lines.push({ key: `${cfg.id}-u`, label: 'BB Upper', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, upper) })
          lines.push({ key: `${cfg.id}-m`, label: 'BB Mid', pane: cfg.pane, kind: 'line', color: '#63738f', data: points(bars, mid) })
          lines.push({ key: `${cfg.id}-l`, label: 'BB Lower', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, lower) })
          break
        }
        case 'RSI':
          lines.push({ key: cfg.id, label: `RSI ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, rsi(closes, p)) })
          break
        case 'ATR':
          lines.push({ key: cfg.id, label: `ATR ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, atr(bars, p)) })
          break
        case 'MACD': {
          const fast = ema(closes, 12), slow = ema(closes, 26)
          const macd = fast.map((v, i) => (v != null && slow[i] != null ? v - (slow[i] as number) : null))
          const sig = ema(macd.filter((v): v is number => v != null), 9)
          const aligned: (number | null)[] = []
          let idx = 0
          for (const v of macd) aligned.push(v == null ? null : sig[idx++] ?? null)
          lines.push({ key: `${cfg.id}-macd`, label: 'MACD', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, macd) })
          lines.push({ key: `${cfg.id}-sig`, label: 'Signal', pane: cfg.pane, kind: 'line', color: '#f5a524', data: points(bars, aligned) })
          lines.push({
            key: `${cfg.id}-hist`, label: 'Histogram', pane: cfg.pane, kind: 'histogram', color: '#3b82f6',
            data: points(bars, macd.map((v, i) => (v != null && aligned[i] != null ? v - (aligned[i] as number) : null))),
          })
          break
        }
        case 'SCRIPT': {
          const src = cfg.script ?? DEFAULT_SCRIPT
          const fn = new Function('bars', 'i', 'C', 'O', 'H', 'L', 'S', 'E', 'R', `"use strict"; return (${src});`) as (
            bars: Candle[], i: number,
            C: (o?: number) => number, O: (o?: number) => number, H: (o?: number) => number, L: (o?: number) => number,
            S: (p: number) => number | null, E: (p: number) => number | null, R: (p: number) => number | null,
          ) => number
          const smaCache = new Map<number, (number | null)[]>()
          const emaCache = new Map<number, (number | null)[]>()
          const rsiCache = new Map<number, (number | null)[]>()
          const get = (cache: Map<number, (number | null)[]>, p: number, calc: () => (number | null)[]) => {
            if (!cache.has(p)) cache.set(p, calc())
            return cache.get(p)![iGlobal]
          }
          const values: (number | null)[] = []
          let iGlobal = 0
          for (; iGlobal < bars.length; iGlobal++) {
            const i = iGlobal
            const at = (field: keyof Candle, offset = 0) => Number(bars[Math.max(0, i - offset)][field])
            try {
              const v = fn(
                bars, i,
                (o = 0) => at('close', o), (o = 0) => at('open', o),
                (o = 0) => at('high', o), (o = 0) => at('low', o),
                (per) => get(smaCache, per, () => sma(closes, per)),
                (per) => get(emaCache, per, () => ema(closes, per)),
                (per) => get(rsiCache, per, () => rsi(closes, per)),
              )
              values.push(Number.isFinite(v) ? v : null)
            } catch { values.push(null) }
          }
          lines.push({ key: cfg.id, label: 'Script', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, values) })
          break
        }
      }
    } catch { /* a bad indicator never breaks the chart */ }
  }
  return lines
}
