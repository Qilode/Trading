import type { Candle } from '../../../shared/types'

export type IndicatorType =
  | 'EMA' | 'SMA' | 'WMA' | 'DEMA' | 'TEMA' | 'HULL' | 'VWAP' | 'BB' | 'DONCHIAN' | 'KELTNER'
  | 'RSI' | 'MACD' | 'ATR' | 'STOCH' | 'STOCHRSI' | 'CCI' | 'ADX' | 'WILLR' | 'MOM' | 'ROC'
  | 'OBV' | 'CMF' | 'SUPERTREND' | 'ICHIMOKU' | 'PSAR' | 'SCRIPT'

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

export const INDICATOR_TYPES: IndicatorType[] = [
  'EMA', 'SMA', 'WMA', 'DEMA', 'TEMA', 'HULL', 'VWAP', 'BB', 'DONCHIAN', 'KELTNER',
  'RSI', 'MACD', 'ATR', 'STOCH', 'STOCHRSI', 'CCI', 'ADX', 'WILLR', 'MOM', 'ROC',
  'OBV', 'CMF', 'SUPERTREND', 'ICHIMOKU', 'PSAR', 'SCRIPT',
]

export function isOscillator(type: IndicatorType): boolean {
  return ['RSI', 'MACD', 'ATR', 'STOCH', 'STOCHRSI', 'CCI', 'ADX', 'WILLR', 'MOM', 'ROC', 'OBV', 'CMF'].includes(type)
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

function wma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  const denom = (period * (period + 1)) / 2
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { out.push(null); continue }
    let sum = 0
    for (let j = 0; j < period; j++) sum += values[i - j] * (period - j)
    out.push(sum / denom)
  }
  return out
}

function dema(values: number[], period: number): (number | null)[] {
  const first = ema(values, period)
  const valid = first.filter((v): v is number => v != null)
  const second = ema(valid, period)
  const out: (number | null)[] = []
  let k = 0
  for (const v of first) out.push(v == null ? null : 2 * v - (second[k++] ?? v))
  return out
}

function tema(values: number[], period: number): (number | null)[] {
  const a = ema(values, period)
  const av = a.filter((v): v is number => v != null)
  const b = ema(av, period)
  const bv = b.filter((v): v is number => v != null)
  const c = ema(bv, period)
  const out: (number | null)[] = []
  let i = 0, j = 0, k = 0
  for (const v of a) {
    if (v == null) { out.push(null); continue }
    const bv2 = b[i++] ?? v
    const cv = c[j++] ?? bv2
    out.push(3 * v - 3 * bv2 + cv)
  }
  void k
  return out
}

function hull(values: number[], period: number): (number | null)[] {
  const half = Math.max(2, Math.floor(period / 2))
  const root = Math.max(2, Math.floor(Math.sqrt(period)))
  const short = wma(values, half)
  const long = wma(values, period)
  const raw = short.map((v, i) => (v != null && long[i] != null ? 2 * v - (long[i] as number) : null))
  const valid = raw.filter((v): v is number => v != null)
  const smooth = wma(valid, root)
  const out: (number | null)[] = []
  let k = 0
  for (const v of raw) out.push(v == null ? null : smooth[k++] ?? null)
  return out
}

function stoch(values: number[], period: number, smoothK = 3): { k: (number | null)[]; d: (number | null)[] } {
  const k: (number | null)[] = []
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { k.push(null); continue }
    const window = values.slice(i - period + 1, i + 1)
    const hi = Math.max(...window), lo = Math.min(...window)
    k.push(hi === lo ? 50 : ((values[i] - lo) / (hi - lo)) * 100)
  }
  const valid = k.filter((v): v is number => v != null)
  const dSmooth = sma(valid, smoothK)
  const d: (number | null)[] = []
  let idx = 0
  for (const v of k) d.push(v == null ? null : dSmooth[idx++] ?? null)
  return { k, d }
}

function cci(bars: Candle[], period: number): (number | null)[] {
  const tp = bars.map((b) => (b.high + b.low + b.close) / 3)
  const out: (number | null)[] = []
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) { out.push(null); continue }
    const mean = tp.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period
    const mad = tp.slice(i - period + 1, i + 1).reduce((a, b) => a + Math.abs(b - mean), 0) / period
    out.push(mad === 0 ? 0 : (tp[i] - mean) / (0.015 * mad))
  }
  return out
}

function adx(bars: Candle[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  let tr = 0, plus = 0, minus = 0, dxSum = 0, count = 0
  for (let i = 0; i < bars.length; i++) {
    if (i === 0) { out.push(null); continue }
    const up = bars[i].high - bars[i - 1].high
    const down = bars[i - 1].low - bars[i].low
    const trNow = Math.max(bars[i].high - bars[i].low, Math.abs(up), Math.abs(down))
    tr += trNow
    plus += up > down && up > 0 ? up : 0
    minus += down > up && down > 0 ? down : 0
    if (i === period) {
      const pdi = tr ? (plus / tr) * 100 : 0
      const mdi = tr ? (minus / tr) * 100 : 0
      dxSum += pdi + mdi ? (Math.abs(pdi - mdi) / (pdi + mdi)) * 100 : 0
      count++
      out.push(dxSum / count)
    } else if (i > period) {
      tr = (tr * (period - 1) + trNow) / period
      plus = (plus * (period - 1) + (up > down && up > 0 ? up : 0)) / period
      minus = (minus * (period - 1) + (down > up && down > 0 ? down : 0)) / period
      const pdi = tr ? (plus / tr) * 100 : 0
      const mdi = tr ? (minus / tr) * 100 : 0
      const dx = pdi + mdi ? (Math.abs(pdi - mdi) / (pdi + mdi)) * 100 : 0
      dxSum = dxSum - (dxSum / count) + dx
      out.push(dxSum / count)
    } else out.push(null)
  }
  return out
}

function willr(bars: Candle[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) { out.push(null); continue }
    const window = bars.slice(i - period + 1, i + 1)
    const hi = Math.max(...window.map((b) => b.high))
    const lo = Math.min(...window.map((b) => b.low))
    out.push(hi === lo ? -50 : (-(hi - bars[i].close) / (hi - lo)) * 100)
  }
  return out
}

function momentum(bars: Candle[], period: number, percent: boolean): (number | null)[] {
  return bars.map((b, i) => {
    if (i < period) return null
    const prev = bars[i - period].close
    if (!prev) return null
    return percent ? ((b.close - prev) / prev) * 100 : b.close - prev
  })
}

function obv(bars: Candle[]): (number | null)[] {
  let sum = 0
  return bars.map((b, i) => {
    if (i > 0) sum += b.close > bars[i - 1].close ? b.volume : b.close < bars[i - 1].close ? -b.volume : 0
    return sum
  })
}

function cmf(bars: Candle[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) { out.push(null); continue }
    let mfv = 0, vol = 0
    for (let j = i - period + 1; j <= i; j++) {
      const b = bars[j]
      const range = b.high - b.low
      const location = range ? ((b.close - b.low) - (b.high - b.close)) / range : 0
      mfv += location * b.volume
      vol += b.volume
    }
    out.push(vol ? mfv / vol : 0)
  }
  return out
}

function donchian(bars: Candle[], period: number) {
  const upper: (number | null)[] = [], lower: (number | null)[] = [], mid: (number | null)[] = []
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) { upper.push(null); lower.push(null); mid.push(null); continue }
    const w = bars.slice(i - period + 1, i + 1)
    const hi = Math.max(...w.map((b) => b.high)), lo = Math.min(...w.map((b) => b.low))
    upper.push(hi); lower.push(lo); mid.push((hi + lo) / 2)
  }
  return { upper, lower, mid }
}

function keltner(bars: Candle[], period: number, mult: number) {
  const closes = bars.map((b) => b.close)
  const mid = ema(closes, period)
  const atrValues = atr(bars, period)
  const upper: (number | null)[] = [], lower: (number | null)[] = []
  for (let i = 0; i < bars.length; i++) {
    if (mid[i] == null || atrValues[i] == null) { upper.push(null); lower.push(null); continue }
    upper.push((mid[i] as number) + mult * (atrValues[i] as number))
    lower.push((mid[i] as number) - mult * (atrValues[i] as number))
  }
  return { upper, mid, lower }
}

function supertrend(bars: Candle[], period: number, mult: number) {
  const atrValues = atr(bars, period)
  const up: (number | null)[] = [], down: (number | null)[] = []
  let upper = 0, lower = 0, dir = 1
  for (let i = 0; i < bars.length; i++) {
    const a = atrValues[i]
    if (a == null) { up.push(null); down.push(null); continue }
    const mid = (bars[i].high + bars[i].low) / 2
    const basicUpper = mid + mult * a
    const basicLower = mid - mult * a
    upper = basicUpper < upper || bars[i - 1]?.close > upper ? basicUpper : upper
    lower = basicLower > lower || bars[i - 1]?.close < lower ? basicLower : lower
    dir = bars[i].close > upper ? 1 : bars[i].close < lower ? -1 : dir
    if (dir > 0) { up.push(lower); down.push(null) } else { down.push(upper); up.push(null) }
  }
  return { up, down }
}

function psar(bars: Candle[], step = 0.02, max = 0.2): (number | null)[] {
  const out: (number | null)[] = []
  if (!bars.length) return out
  let bull = true
  let sar = bars[0].low
  let ep = bars[0].high
  let af = step
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    sar += af * (ep - sar)
    if (bull) {
      if (b.low < sar) { bull = false; sar = ep; ep = b.low; af = step }
      else if (b.high > ep) { ep = b.high; af = Math.min(max, af + step) }
    } else {
      if (b.high > sar) { bull = true; sar = ep; ep = b.high; af = step }
      else if (b.low < ep) { ep = b.low; af = Math.min(max, af + step) }
    }
    out.push(sar)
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
        case 'WMA':
          lines.push({ key: cfg.id, label: `WMA ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, wma(closes, p)) })
          break
        case 'DEMA':
          lines.push({ key: cfg.id, label: `DEMA ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, dema(closes, p)) })
          break
        case 'TEMA':
          lines.push({ key: cfg.id, label: `TEMA ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, tema(closes, p)) })
          break
        case 'HULL':
          lines.push({ key: cfg.id, label: `Hull ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, hull(closes, p)) })
          break
        case 'DONCHIAN': {
          const d = donchian(bars, p)
          lines.push({ key: `${cfg.id}-u`, label: `Donchian ${p} Upper`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, d.upper) })
          lines.push({ key: `${cfg.id}-m`, label: 'Donchian Mid', pane: cfg.pane, kind: 'line', color: '#63738f', data: points(bars, d.mid) })
          lines.push({ key: `${cfg.id}-l`, label: `Donchian ${p} Lower`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, d.lower) })
          break
        }
        case 'KELTNER': {
          const k = keltner(bars, p, 2)
          lines.push({ key: `${cfg.id}-u`, label: 'Keltner Upper', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, k.upper) })
          lines.push({ key: `${cfg.id}-m`, label: 'Keltner Mid', pane: cfg.pane, kind: 'line', color: '#f5a524', data: points(bars, k.mid) })
          lines.push({ key: `${cfg.id}-l`, label: 'Keltner Lower', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, k.lower) })
          break
        }
        case 'SUPERTREND': {
          const st = supertrend(bars, p, 3)
          lines.push({ key: `${cfg.id}-up`, label: 'Supertrend Up', pane: cfg.pane, kind: 'line', color: '#26d0a4', data: points(bars, st.up) })
          lines.push({ key: `${cfg.id}-dn`, label: 'Supertrend Down', pane: cfg.pane, kind: 'line', color: '#f2555a', data: points(bars, st.down) })
          break
        }
        case 'PSAR':
          lines.push({ key: cfg.id, label: 'Parabolic SAR', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, psar(bars)) })
          break
        case 'ICHIMOKU': {
          const conv = (i: number, n: number) => {
            if (i < n - 1) return null
            const w = bars.slice(i - n + 1, i + 1)
            return (Math.max(...w.map((b) => b.high)) + Math.min(...w.map((b) => b.low))) / 2
          }
          const tenkan: (number | null)[] = [], kijun: (number | null)[] = [], spanA: (number | null)[] = [], spanB: (number | null)[] = []
          for (let i = 0; i < bars.length; i++) {
            tenkan.push(conv(i, 9)); kijun.push(conv(i, 26))
            const a = conv(i, 9), b = conv(i, 26)
            spanA.push(a != null && b != null ? (a + b) / 2 : null)
            spanB.push(conv(i, 52))
          }
          lines.push({ key: `${cfg.id}-t`, label: 'Ichimoku Tenkan', pane: cfg.pane, kind: 'line', color: '#22d3ee', data: points(bars, tenkan) })
          lines.push({ key: `${cfg.id}-k`, label: 'Ichimoku Kijun', pane: cfg.pane, kind: 'line', color: '#f2555a', data: points(bars, kijun) })
          lines.push({ key: `${cfg.id}-a`, label: 'Senkou A', pane: cfg.pane, kind: 'line', color: 'rgba(38,208,164,.7)', data: points(bars, spanA) })
          lines.push({ key: `${cfg.id}-b`, label: 'Senkou B', pane: cfg.pane, kind: 'line', color: 'rgba(242,85,90,.7)', data: points(bars, spanB) })
          break
        }
        case 'STOCH': {
          const s = stoch(closes, p)
          lines.push({ key: `${cfg.id}-k`, label: `Stoch %K ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, s.k) })
          lines.push({ key: `${cfg.id}-d`, label: 'Stoch %D', pane: cfg.pane, kind: 'line', color: '#f5a524', data: points(bars, s.d) })
          break
        }
        case 'STOCHRSI': {
          const r = rsi(closes, p)
          const valid = r.filter((v): v is number => v != null)
          const s = stoch(valid, 14, 3)
          const alignedK: (number | null)[] = [], alignedD: (number | null)[] = []
          let ki = 0, di = 0
          for (const v of r) {
            if (v == null) { alignedK.push(null); alignedD.push(null) }
            else { alignedK.push(s.k[ki++] ?? null); alignedD.push(s.d[di++] ?? null) }
          }
          lines.push({ key: `${cfg.id}-k`, label: 'StochRSI K', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, alignedK) })
          lines.push({ key: `${cfg.id}-d`, label: 'StochRSI D', pane: cfg.pane, kind: 'line', color: '#f5a524', data: points(bars, alignedD) })
          break
        }
        case 'CCI':
          lines.push({ key: cfg.id, label: `CCI ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, cci(bars, p)) })
          break
        case 'ADX':
          lines.push({ key: cfg.id, label: `ADX ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, adx(bars, p)) })
          break
        case 'WILLR':
          lines.push({ key: cfg.id, label: `Williams %R ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, willr(bars, p)) })
          break
        case 'MOM':
          lines.push({ key: cfg.id, label: `Momentum ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, momentum(bars, p, false)) })
          break
        case 'ROC':
          lines.push({ key: cfg.id, label: `ROC ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, momentum(bars, p, true)) })
          break
        case 'OBV':
          lines.push({ key: cfg.id, label: 'On-Balance Volume', pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, obv(bars)) })
          break
        case 'CMF':
          lines.push({ key: cfg.id, label: `Chaikin Money Flow ${p}`, pane: cfg.pane, kind: 'line', color: cfg.color, data: points(bars, cmf(bars, p)) })
          break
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
