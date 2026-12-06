import type { Candle } from '../../../shared/types'
import { aggregateCandles, bucketStart, tfInfo } from '../../../shared/timeframes'

export interface AqzDrawing {
  kind: 'line' | 'box' | 'label' | 'arrow'
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  time?: number
  price?: number
  text?: string
  color: string
  textColor?: string
  width?: number
  fill?: string
  size?: 'tiny' | 'small'
  anchor?: 'left' | 'center' | 'right'
  direction?: 'up' | 'down'
}

export interface AqzDashboard {
  biasSource: string
  bias: 'BULLISH' | 'BEARISH'
  status: 'ALIGNED & FIBBED' | 'WAITING SETUP'
  aligned: boolean
}

export interface AqzResult {
  name: string
  drawings: AqzDrawing[]
  dashboard?: AqzDashboard
}

interface AqzInputs {
  biasMode: string
  htfTimeframe: string
  prefEntryCol: string
  navyCol: string
  prefEntryW: number
  fiboW: number
  entryBoxCol: string
  showLabels: boolean
  lineLength: number
  showArrows: boolean
  bullArrowCol: string
  bearArrowCol: string
  showDashboard: boolean
}

const LEVELS = [
  0.0, 0.5, 0.625, 1.0,
  -0.5, -0.625, -1.5, -1.625, -2.5, -2.625,
  -3.5, -3.625, -4.5, -4.625, -5.5, -5.625,
  -6.5, -6.625, -7.5, -7.625, -8.5, -8.625,
  -9.5, -9.625, -10.5, -10.625, -11.5, -11.625,
  -12.5, -12.625, -13.5, -13.625, -14.5, -14.625,
  -15.5, -15.625, -16.5, -16.625, -17.5, -17.625,
  -18.5, -18.625, -19.5, -19.625, -20.5, -20.625,
]

const NAMED: Record<string, string> = {
  aqua: '#22d3ee',
  navy: '#1e3a8a',
  teal: '#14b8a6',
  maroon: '#b91c1c',
  gray: '#94a3b8',
  white: '#e2e8f0',
  black: '#0b0f18',
  orange: '#f5a524',
  yellow: '#facc15',
  purple: '#a78bfa',
  red: '#f2555a',
  green: '#26d0a4',
  blue: '#3b82f6',
}

function splitTopLevel(inner: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote = ''
  let current = ''
  for (const ch of inner) {
    if (quote) {
      current += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '(' || ch === '[') depth++
    if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      out.push(current)
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) out.push(current)
  return out
}

function extractBalanced(text: string, open: number): string | null {
  let depth = 0
  let quote = ''
  for (let i = open; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return text.slice(open + 1, i)
    }
  }
  return null
}

function inputCall(code: string, variable: string): string | null {
  const line = code.split('\n').find((l) => new RegExp(`^\\s*${variable}\\s*=`).test(l))
  if (!line) return null
  const idx = line.indexOf('input.')
  if (idx < 0) return null
  const open = line.indexOf('(', idx)
  if (open < 0) return null
  return extractBalanced(line, open)
}

function firstArg(code: string, variable: string): string {
  const call = inputCall(code, variable)
  if (!call) return ''
  return splitTopLevel(call)[0]?.trim() ?? ''
}

function stringArg(code: string, variable: string, fallback: string): string {
  const raw = firstArg(code, variable).trim()
  const quoted = raw.match(/^(['"])([\s\S]*)\1$/)
  return quoted ? quoted[2] : raw || fallback
}

function inputBool(code: string, variable: string, fallback: boolean): boolean {
  const raw = firstArg(code, variable)
  if (!raw) return fallback
  return raw.toLowerCase() === 'true'
}

function inputInt(code: string, variable: string, fallback: number, min = 1): number {
  const raw = Number.parseInt(firstArg(code, variable) || '', 10)
  return Number.isFinite(raw) ? Math.max(min, raw) : fallback
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = Number.parseInt(full, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

function parsePineColor(raw: string): string {
  const t = raw.trim()
  const rgb = t.match(/color\.rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/)
  if (rgb) return `rgb(${rgb[1]}, ${rgb[2]}, ${rgb[3]})`
  const clear = t.match(/color\.new\(\s*color\.([a-z_]+)\s*,\s*(\d+)\s*\)/)
  if (clear) {
    const base = NAMED[clear[1]] ?? '#22d3ee'
    const alpha = Math.max(0, Math.min(100, Number(clear[2])) / 100)
    return hexToRgba(base, 1 - alpha)
  }
  const named = t.match(/color\.([a-z_]+)/)
  if (named) return NAMED[named[1]] ?? '#22d3ee'
  if (/^#[0-9a-f]{3,8}$/i.test(t)) return t
  return '#22d3ee'
}

function parseAqzInputs(code: string): AqzInputs {
  return {
    biasMode: stringArg(code, 'bias_mode', 'Auto (H4 Bias)'),
    htfTimeframe: stringArg(code, 'htf_timeframe', '240'),
    prefEntryCol: parsePineColor(firstArg(code, 'pref_entry_col') || 'color.aqua'),
    navyCol: parsePineColor(firstArg(code, 'navy_col') || 'color.navy'),
    prefEntryW: inputInt(code, 'pref_entry_w', 2, 1),
    fiboW: inputInt(code, 'fibo_w', 1, 1),
    entryBoxCol: parsePineColor(firstArg(code, 'entry_box_col') || 'color.new(color.aqua, 80)'),
    showLabels: inputBool(code, 'show_labels', false),
    lineLength: inputInt(code, 'line_length', 45, 10),
    showArrows: inputBool(code, 'show_arrows', true),
    bullArrowCol: parsePineColor(firstArg(code, 'bull_arrow_col') || 'color.rgb(0, 150, 136)'),
    bearArrowCol: parsePineColor(firstArg(code, 'bear_arrow_col') || 'color.rgb(242, 54, 69)'),
    showDashboard: inputBool(code, 'show_dashboard', true),
  }
}

function indicatorName(code: string): string {
  return code.match(/indicator\s*\(\s*"([^"]+)"/)?.[1] ?? 'AQZ MTF Alignment Fib Engine'
}

function pineTfToAppCode(tf: string): string {
  const t = tf.trim().toUpperCase()
  if (t === '240') return '4h'
  if (t === '60') return '1h'
  if (t === '30') return '30m'
  if (t === '15') return '15m'
  if (t === '5') return '5m'
  if (t === '1') return '1m'
  if (t === 'D' || t === '1D') return '1d'
  if (t === 'W' || t === '1W') return '1w'
  if (t === 'M' || t === '1M') return '1M'
  const match = t.match(/^(\d+)(H|D|W|M)$/)
  if (match) {
    const n = Number(match[1])
    if (match[2] === 'H') return n <= 12 ? `${n}h` : '1d'
    if (match[2] === 'D') return `${n}d`
    if (match[2] === 'W') return n === 1 ? '1w' : '1M'
    if (match[2] === 'M') return n === 1 ? '1M' : '1M'
  }
  return tfInfo(tf).code
}

export function isAqzScript(code: string): boolean {
  return /array\.new_line/.test(code)
    && /line\.new/.test(code)
    && (/AQZ/i.test(code) || /MTF Alignment/i.test(code) || /ltf_anchor_0/.test(code))
}

function aggregateTo(bars: Candle[], target: string): Candle[] {
  return aggregateCandles(bars, target)
}

function simulate(bars: Candle[], inputs: AqzInputs, chartTimeframe: string, name: string): AqzResult {
  const n = bars.length
  const chartTf = tfInfo(chartTimeframe)
  let htfCode = pineTfToAppCode(inputs.htfTimeframe)
  if (inputs.biasMode === 'Auto (Current Chart Timeframe)') htfCode = chartTimeframe
  if (tfInfo(htfCode).seconds < chartTf.seconds) htfCode = chartTimeframe
  const htf = aggregateTo(bars, htfCode)
  if (n < 30 || htf.length < 2) return { name, drawings: [] }

  const lastIndex = n - 1
  let autoBias = 0
  let ltfDir = 0
  let anchor0: number | null = null
  let anchor1: number | null = null
  let setupBar = 0
  let lastHtfT1: number | null = null
  let activeBias = 1

  const prevHtf = (time: number) => {
    const bucket = bucketStart(time, htfCode)
    let lo = 0
    let hi = htf.length - 1
    let ans = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (htf[mid].time < bucket) {
        ans = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    return ans
  }

  for (let i = 0; i < n; i++) {
    const b = bars[i]
    const p = prevHtf(b.time)
    const h1 = p >= 0 ? htf[p] : htf[0]
    const h2 = p > 0 ? htf[p - 1] : htf[0]

    const htfBullEngulf = h2.close < h2.open && h1.close > h1.open && h1.close >= h2.high && h1.open <= h2.close
    const htfBearEngulf = h2.close > h2.open && h1.close < h1.open && h1.close <= h2.low && h1.open >= h2.close
    const htfInside = h2.high >= h1.high && h2.low <= h1.low
    const htfBullInside = htfInside && h1.close > h2.high
    const htfBearInside = htfInside && h1.close < h2.low

    if (lastHtfT1 === null) lastHtfT1 = h1.time
    else if (h1.time !== lastHtfT1) {
      if ((htfBullEngulf || htfBullInside) && autoBias !== 1) autoBias = 1
      else if ((htfBearEngulf || htfBearInside) && autoBias !== -1) autoBias = -1
      lastHtfT1 = h1.time
    }
    if (autoBias === 0) autoBias = h1.close >= h1.open ? 1 : -1

    activeBias = inputs.biasMode === 'Force Bullish (Buy)'
      ? 1
      : inputs.biasMode === 'Force Bearish (Sell)'
        ? -1
        : autoBias

    const prev2 = bars[i - 2]
    const prev1 = bars[i - 1]
    if (prev2 && prev1) {
      const bullEngulf = prev2.close < prev2.open && prev1.close > prev1.open
        && prev1.close >= prev2.high && prev1.open <= prev2.close
      const bearEngulf = prev2.close > prev2.open && prev1.close < prev1.open
        && prev1.close <= prev2.low && prev1.open >= prev2.close
      const inside = prev2.high >= prev1.high && prev2.low <= prev1.low
      const bullInside = inside && prev1.close > prev2.high
      const bearInside = inside && prev1.close < prev2.low
      const bullAligned = activeBias === 1 && (bullEngulf || bullInside)
      const bearAligned = activeBias === -1 && (bearEngulf || bearInside)

      if (bullAligned) {
        ltfDir = 1
        anchor0 = prev2.high
        anchor1 = prev2.low
        setupBar = i - 1
      } else if (bearAligned) {
        ltfDir = -1
        anchor0 = prev2.low
        anchor1 = prev2.high
        setupBar = i - 1
      }
    }

    if (anchor0 === null || anchor1 === null) {
      if (i >= 25) {
        ltfDir = activeBias
        setupBar = i - 25
        if (activeBias === 1) {
          anchor0 = bars[i - 25].high
          anchor1 = bars[i - 25].low
        } else {
          anchor0 = bars[i - 25].low
          anchor1 = bars[i - 25].high
        }
      }
    }
  }

  if (anchor0 === null || anchor1 === null) return { name, drawings: [] }

  const a0 = anchor0
  const a1 = anchor1
  const diff = a1 - a0
  const startIndex = Math.max(0, Math.min(lastIndex, Math.max(setupBar, lastIndex - 100)))
  const startTime = bars[startIndex].time
  const endTime = bars[lastIndex].time + inputs.lineLength * chartTf.seconds
  const drawings: AqzDrawing[] = []

  for (const lvl of LEVELS) {
    const target = a0 + diff * lvl
    const isPref = lvl === 0.5 || lvl === 0.625
    const color = isPref ? inputs.prefEntryCol : inputs.navyCol
    const width = isPref ? inputs.prefEntryW : inputs.fiboW
    drawings.push({ kind: 'line', x1: startTime, y1: target, x2: endTime, y2: target, color, width })
    if (inputs.showLabels) {
      const text = isPref
        ? `${target.toFixed(2)} (Preferred Entry: ${lvl})`
        : `${target.toFixed(2)} (${lvl})`
      drawings.push({
        kind: 'label',
        time: endTime,
        price: target,
        text,
        color,
        textColor: '#fff',
        size: isPref ? 'small' : 'tiny',
        anchor: 'left',
      })
    }
  }

  const pTop = a0 + diff * 0.625
  const pBot = a0 + diff * 0.500
  drawings.push({
    kind: 'box',
    x1: startTime,
    y1: Math.max(pTop, pBot),
    x2: endTime,
    y2: Math.min(pTop, pBot),
    color: inputs.prefEntryCol,
    fill: inputs.entryBoxCol,
  })

  if (inputs.showArrows && ltfDir === activeBias) {
    const db050 = a0 + diff * 0.500
    const db079 = a0 + diff * 0.790
    const dbMax = Math.max(db050, db079)
    const dbMin = Math.min(db050, db079)
    for (let barIdx = startIndex; barIdx <= lastIndex; barIdx++) {
      const offset = lastIndex - barIdx
      const cHigh = bars[offset].high
      const cLow = bars[offset].low
      if (cLow <= dbMax && cHigh >= dbMin) {
        drawings.push({
          kind: 'arrow',
          time: bars[barIdx].time,
          price: activeBias === 1 ? cLow : cHigh,
          text: activeBias === 1 ? 'BUY' : 'SELL',
          color: activeBias === 1 ? inputs.bullArrowCol : inputs.bearArrowCol,
          direction: activeBias === 1 ? 'up' : 'down',
        })
      }
    }
  }

  const tfLabel = inputs.biasMode === 'Auto (Current Chart Timeframe)'
    ? 'Chart TF'
    : inputs.biasMode === 'Auto (H4 Bias)'
      ? 'H4'
      : 'Manual'
  const aligned = ltfDir === activeBias && ltfDir !== 0
  const dashboard: AqzDashboard = {
    biasSource: tfLabel,
    bias: activeBias === 1 ? 'BULLISH' : 'BEARISH',
    status: aligned ? 'ALIGNED & FIBBED' : 'WAITING SETUP',
    aligned,
  }
  return { name, drawings, dashboard: inputs.showDashboard ? dashboard : undefined }
}

export function runAqzPine(code: string, bars: Candle[], chartTimeframe: string): AqzResult {
  const inputs = parseAqzInputs(code)
  return simulate(bars, inputs, chartTimeframe, indicatorName(code))
}