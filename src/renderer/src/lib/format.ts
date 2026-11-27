export function fmtPrice(value: number | undefined, precision = 2): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return value.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  })
}

export function fmtCompact(value: number | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`
  if (abs >= 1) return value.toFixed(2)
  if (abs >= 0.01) return value.toFixed(4)
  if (abs > 0) return value.toFixed(6)
  return '0'
}

export function fmtPct(value: number | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}

export function fmtSigned(value: number, precision = 2): string {
  return `${value >= 0 ? '+' : ''}${fmtPrice(value, precision)}`
}

export function fmtClock(seconds: number): string {
  return new Date(seconds * 1000).toLocaleTimeString('en-GB', { hour12: false })
}

export function fmtDateTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString('en-GB', { hour12: false, dateStyle: 'medium', timeStyle: 'medium' })
}

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function inferPrecision(price: number): number {
  if (price >= 10000) return 2
  if (price >= 100) return 2
  if (price >= 1) return 4
  if (price >= 0.01) return 5
  return 8
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

