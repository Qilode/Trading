import type { Candle } from '../../../shared/types'
import { isAqzScript, runAqzPine, type AqzDashboard, type AqzDrawing } from './aqz'
import { AQZ_PINE } from './aqz-example'

export interface PinePlot {
  key: string
  title: string
  color: string
  data: { time: number; value: number }[]
  overlay: boolean
}

export interface PineResult {
  name: string
  overlay: boolean
  plots: PinePlot[]
  drawings?: AqzDrawing[]
  dashboard?: AqzDashboard
  error?: string
}

interface CompiledPine {
  name: string
  overlay: boolean
  run: (
    bars: Candle[], close: number[], open: number[], high: number[], low: number[], volume: number[],
    ta: Record<string, (...args: never[]) => (number | null)[]>, math: Record<string, (...args: number[]) => number>,
    plots: { data: number | number[]; color: string; title: string }[],
  ) => void
}

const cache = new Map<string, CompiledPine | { error: string }>()

const COLORS: Record<string, string> = {
  blue: '#3b82f6', red: '#f2555a', green: '#26d0a4', orange: '#f5a524', yellow: '#facc15',
  purple: '#a78bfa', cyan: '#22d3ee', white: '#e2e8f0', gray: '#94a3b8', silver: '#cbd5e1',
  aqua: '#22d3ee', fuchsia: '#f472b6', lime: '#84cc16', maroon: '#b91c1c', navy: '#1e3a8a',
  olive: '#65a30d', teal: '#14b8a6', black: '#0b0f18',
}

function colorValue(raw: string | undefined): string {
  const v = (raw ?? '').trim()
  const named = v.replace(/^color\./, '')
  if (COLORS[named]) return COLORS[named]
  if (/^#[0-9a-f]{3,8}$/i.test(v)) return v
  return '#22d3ee'
}

function stringValue(raw: string): string {
  const m = raw.trim().match(/^(['"])(.*?)\1/)
  return m ? m[2] : ''
}

function extractCall(source: string, name: string): { inner: string; start: number; end: number } | null {
  const idx = source.indexOf(`${name}(`)
  if (idx < 0) return null
  let depth = 0
  let quote = ''
  for (let i = idx + name.length; i < source.length; i++) {
    const ch = source[i]
    if (quote) { if (ch === quote && source[i - 1] !== '\\') quote = ''; continue }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return { inner: source.slice(idx + name.length + 1, i), start: idx, end: i + 1 }
    }
  }
  return null
}

function splitArgs(inner: string): string[] {
  const out: string[] = []
  let depth = 0, quote = '', current = ''
  for (const ch of inner) {
    if (quote) { current += ch; if (ch === quote) quote = ''; continue }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue }
    if (ch === '(' || ch === '[') depth++
    if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) { out.push(current); current = ''; continue }
    current += ch
  }
  if (current.trim()) out.push(current)
  return out
}

function compile(code: string): CompiledPine | { error: string } {
  const cached = cache.get(code)
  if (cached) return cached

  try {
    let src = code.replace(/\/\/.*$/gm, '')
    const indicator = extractCall(src, 'indicator')
    let name = 'Pine Indicator'
    let overlay = true
    if (indicator) {
      const args = splitArgs(indicator.inner)
      if (args[0]) name = stringValue(args[0]) || 'Pine Indicator'
      overlay = !/\boverlay\s*=\s*false\b/.test(indicator.inner)
      src = src.slice(0, indicator.start) + src.slice(indicator.end)
    }

    // Common Pine syntax -> JS
    src = src
      .replace(/\bnot\s+/g, '!')
      .replace(/\s+and\s+/g, ' && ')
      .replace(/\s+or\s+/g, ' || ')
      .replace(/\bna\b/g, 'null')
      .replace(/\b(var\s+)?(series\s+)?(float|int|bool|string|color)\s+(\w+)\s*=/g, 'let $4 =')
      .replace(/^(\s*)([a-zA-Z_]\w*)\s*=\s*(?!=)/gm, '$1let $2 = ')
      .replace(/\bcolor\.(\w+)\b/g, (_, n: string) => JSON.stringify(COLORS[n] ?? '#22d3ee'))

    // Replace plot()/hline() with pushes into the plots array (reverse order keeps offsets valid).
    const replacements: { start: number; end: number; text: string }[] = []
    for (const callName of ['plot', 'hline', 'plotshape', 'alertcondition', 'bgcolor']) {
      let search = src
      let offset = 0
      while (true) {
        const call = extractCall(search, callName)
        if (!call) break
        const start = offset + call.start
        const end = offset + call.end
        const args = splitArgs(call.inner)
        if (callName === 'plot') {
          const expr = args[0] ?? '0'
          const color = colorValue(args[1])
          const title = stringValue(args.find((a) => /^\s*title\s*=/i.test(a)) ?? args[2] ?? '') || `Plot ${replacements.length + 1}`
          replacements.push({ start, end, text: `plots.push({data: (${expr}), color: ${JSON.stringify(color)}, title: ${JSON.stringify(title)}})` })
        } else if (callName === 'hline') {
          const expr = args[0] ?? '0'
          const color = colorValue(args.find((a) => /^\s*color\s*=/i.test(a)) ?? args[2])
          const title = stringValue(args.find((a) => /^\s*title\s*=/i.test(a)) ?? args[1]) || 'Level'
          replacements.push({ start, end, text: `plots.push({data: (${expr}), color: ${JSON.stringify(color)}, title: ${JSON.stringify(title)}})` })
        } else {
          replacements.push({ start, end, text: 'void 0' })
        }
        search = search.slice(call.end)
        offset = end
      }
    }
    replacements.sort((a, b) => b.start - a.start)
    for (const r of replacements) src = src.slice(0, r.start) + r.text + src.slice(r.end)

    const body = `
      "use strict";
      const plot = () => {};
      const plotshape = () => {};
      const hline = () => {};
      const alertcondition = () => {};
      const bgcolor = () => {};
      const input = Object.assign((def) => def, {
        int: (d) => d, float: (d) => d, bool: (d) => d, string: (d) => d, color: (d) => d, source: (d) => d
      });
      const color = ${JSON.stringify(COLORS)};
      ${src}
    `
    const fn = new Function('bars', 'close', 'open', 'high', 'low', 'volume', 'ta', 'math', 'plots', body) as (
      bars: Candle[], close: number[], open: number[], high: number[], low: number[], volume: number[],
      ta: Record<string, (...args: never[]) => (number | null)[]>, math: Record<string, (...args: number[]) => number>,
      plots: { data: number | number[]; color: string; title: string }[],
    ) => void
    // Validate by compiling; execution happens with real bars below.
    const compiled: CompiledPine = { name, overlay, run: fn }
    cache.set(code, compiled)
    return compiled
  } catch (err) {
    const result = { error: err instanceof Error ? err.message : String(err) }
    cache.set(code, result)
    return result
  }
}

function sma(values: (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0
    sum += v
    if (i >= period) sum -= values[i - period] ?? 0
    out.push(i >= period - 1 ? sum / period : null)
  }
  return out
}

function ema(values: (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = []
  const k = 2 / (period + 1)
  let prev = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0
    prev = i === 0 ? v : v * k + prev * (1 - k)
    out.push(i >= period - 1 ? prev : null)
  }
  return out
}

export function runPine(code: string, bars: Candle[], timeframe = '1m'): PineResult {
  if (isAqzScript(code)) {
    const result = runAqzPine(code, bars, timeframe)
    return { name: result.name, overlay: true, plots: [], drawings: result.drawings, dashboard: result.dashboard }
  }
  const compiled = compile(code)
  if ('error' in compiled) return { name: 'Pine Indicator', overlay: true, plots: [], error: compiled.error }
  const close = bars.map((b) => b.close)
  const open = bars.map((b) => b.open)
  const high = bars.map((b) => b.high)
  const low = bars.map((b) => b.low)
  const volume = bars.map((b) => b.volume)
  const ta = {
    sma: (a: (number | null)[], n: number) => sma(a, n),
    ema: (a: (number | null)[], n: number) => ema(a, n),
    wma: (a: (number | null)[], n: number) => {
      const denom = (n * (n + 1)) / 2
      return a.map((_, i) => {
        if (i < n - 1) return null
        let sum = 0
        for (let j = 0; j < n; j++) sum += (a[i - j] ?? 0) * (n - j)
        return sum / denom
      })
    },
    rsi: (a: (number | null)[], n: number) => {
      const out: (number | null)[] = []
      let gain = 0, loss = 0
      for (let i = 0; i < a.length; i++) {
        if (i === 0) { out.push(null); continue }
        const diff = (a[i] ?? 0) - (a[i - 1] ?? 0)
        const up = Math.max(diff, 0), down = Math.max(-diff, 0)
        if (i <= n) { gain += up / n; loss += down / n; out.push(i === n ? 100 - 100 / (1 + (loss ? gain / loss : 100)) : null) }
        else { gain = (gain * (n - 1) + up) / n; loss = (loss * (n - 1) + down) / n; out.push(100 - 100 / (1 + (loss ? gain / loss : 100))) }
      }
      return out
    },
    atr: (n: number) => {
      const out: (number | null)[] = []
      let prev = 0
      for (let i = 0; i < bars.length; i++) {
        const tr = i === 0 ? high[i] - low[i] : Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1]))
        prev = i === 0 ? tr : (prev * (n - 1) + tr) / n
        out.push(i >= n - 1 ? prev : null)
      }
      return out
    },
    highest: (a: (number | null)[], n: number) => a.map((_, i) => i < n - 1 ? null : Math.max(...a.slice(i - n + 1, i + 1).filter((v): v is number => v != null))),
    lowest: (a: (number | null)[], n: number) => a.map((_, i) => i < n - 1 ? null : Math.min(...a.slice(i - n + 1, i + 1).filter((v): v is number => v != null))),
    crossover: (a: (number | null)[], b: (number | null)[]) => a.map((v, i) => i > 0 && v != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && v > (b[i] as number) && (a[i - 1] as number) <= (b[i - 1] as number) ? 1 : 0),
    crossunder: (a: (number | null)[], b: (number | null)[]) => a.map((v, i) => i > 0 && v != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && v < (b[i] as number) && (a[i - 1] as number) >= (b[i - 1] as number) ? 1 : 0),
    change: (a: (number | null)[], n = 1) => a.map((v, i) => i >= n && v != null && a[i - n] != null ? v - (a[i - n] as number) : null),
    roc: (a: (number | null)[], n = 1) => a.map((v, i) => i >= n && v != null && a[i - n] ? ((v - (a[i - n] as number)) / (a[i - n] as number)) * 100 : null),
    stdev: (a: (number | null)[], n: number) => a.map((_, i) => {
      if (i < n - 1) return null
      const w = a.slice(i - n + 1, i + 1).filter((v): v is number => v != null)
      if (!w.length) return null
      const m = w.reduce((x, y) => x + y, 0) / w.length
      return Math.sqrt(w.reduce((x, y) => x + (y - m) ** 2, 0) / w.length)
    }),
    vwap: () => {
      let pv = 0, vol = 0
      return bars.map((b) => {
        const typical = (b.high + b.low + b.close) / 3
        pv += typical * b.volume; vol += b.volume
        return vol ? pv / vol : null
      })
    },
  } as unknown as Record<string, (...args: never[]) => (number | null)[]>
  const math = {
    abs: Math.abs, max: Math.max, min: Math.min, sqrt: Math.sqrt, pow: Math.pow,
    round: Math.round, floor: Math.floor, ceil: Math.ceil, log: Math.log, exp: Math.exp, sign: Math.sign,
  }

  const rawPlots: { data: number | number[]; color: string; title: string }[] = []
  try {
    compiled.run(bars, close, open, high, low, volume, ta, math, rawPlots)
  } catch (err) {
    return { name: compiled.name, overlay: compiled.overlay, plots: [], error: err instanceof Error ? err.message : String(err) }
  }

  const plots = rawPlots.map((p, i) => {
    const values = typeof p.data === 'number' ? bars.map(() => p.data as number) : p.data
    const data: { time: number; value: number }[] = []
    values.forEach((v, idx) => {
      if (v != null && Number.isFinite(v) && bars[idx]) data.push({ time: bars[idx].time, value: v })
    })
    return { key: `pine-${i}`, title: p.title || `Plot ${i + 1}`, color: p.color, data, overlay: compiled.overlay }
  })
  return { name: compiled.name, overlay: compiled.overlay, plots }
}

export const PINE_EXAMPLES = {
  'EMA Trend': `indicator("EMA Trend", overlay=true)\nfast = ta.ema(close, 21)\nslow = ta.ema(close, 55)\nplot(fast, color=color.cyan, title="EMA 21")\nplot(slow, color=color.orange, title="EMA 55")`,
  'RSI Oscillator': `indicator("RSI Pine", overlay=false)\nr = ta.rsi(close, 14)\nplot(r, color=color.purple, title="RSI 14")\nhline(70, title="Overbought", color=color.red)\nhline(30, title="Oversold", color=color.green)`,
  'Bollinger Bands': `indicator("BB Pine", overlay=true)\nbasis = ta.sma(close, 20)\ndev = ta.stdev(close, 20) * 2\nplot(basis + dev, color=color.blue, title="Upper")\nplot(basis, color=color.gray, title="Basis")\nplot(basis - dev, color=color.blue, title="Lower")`,
  'AQZ MTF Fib Engine': AQZ_PINE,
}
