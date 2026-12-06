import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Candle, SyntXSymbol, SyntXStatus } from '../shared/types'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let child: ChildProcessWithoutNullStreams | null = null
let starting: Promise<void> | null = null
let buffer = ''
let stderrTail = ''
let nextId = 1

interface Pending {
  resolve: (value: any) => void
  reject: (reason: Error) => void
}

const pending = new Map<number, Pending>()

function scriptPath(): string {
  const packaged = join(process.resourcesPath ?? '', 'syntrix_bridge.py')
  if (existsSync(packaged)) return packaged
  return join(__dirname, '../../scripts/syntrix_bridge.py')
}

function findPython(): string | null {
  if (process.env.SYNTX_PYTHON) return process.env.SYNTX_PYTHON
  const candidates = process.platform === 'win32'
    ? ['python', 'py', 'python3']
    : ['python3', 'python']
  const hasPackage = (candidate: string) => {
    try {
      return spawnSync(candidate, ['-c', 'import MetaTrader5'], { stdio: 'ignore' }).status === 0
    } catch {
      return false
    }
  }
  return candidates.find(hasPackage) ?? candidates[0] ?? null
}

function rejectAll(error: Error) {
  for (const entry of pending.values()) entry.reject(error)
  pending.clear()
}

function startBridge(): Promise<void> {
  return new Promise((resolve, reject) => {
    const python = findPython()
    if (!python) {
      reject(new Error('No Python interpreter found. Install Python 3.10+ or set SYNTX_PYTHON to the python.exe you use.'))
      return
    }
    const proc = spawn(python, [scriptPath()], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    })
    child = proc
    buffer = ''
    stderrTail = ''

    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (chunk: string) => {
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (line) handleLine(line)
        index = buffer.indexOf('\n')
      }
    })

    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk: string) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-2000)
    })

    proc.on('error', (err) => {
      if (child === proc) child = null
      rejectAll(new Error(`Could not start the MT5 bridge: ${err.message}`))
      reject(new Error(`Could not start the MT5 bridge: ${err.message}`))
    })

    proc.on('exit', (code, signal) => {
      if (child === proc) child = null
      const error = new Error(
        `MT5 bridge stopped${code !== null ? ` (exit ${code})` : ''}${signal ? ` (${signal})` : ''}${stderrTail ? `: ${stderrTail.trim()}` : ''}`,
      )
      rejectAll(error)
      if (!starting) reject(error)
    })

    setTimeout(() => {
      if (child === proc && child.exitCode === null) resolve()
    }, 250)
  })
}

function handleLine(line: string) {
  let message: any
  try { message = JSON.parse(line) } catch { return }
  const entry = pending.get(Number(message.id))
  if (!entry) return
  pending.delete(Number(message.id))
  if (message.ok) entry.resolve(message.data)
  else entry.reject(new Error(String(message.error || 'MT5 bridge error')))
}

async function ensureBridge(): Promise<void> {
  if (child && child.exitCode === null) return
  if (!starting) {
    starting = startBridge().finally(() => { starting = null })
  }
  await starting
}

function call<T>(cmd: string, params: Record<string, unknown> = {}): Promise<T> {
  return ensureBridge().then(() => new Promise<T>((resolve, reject) => {
    if (!child || child.exitCode !== null) {
      reject(new Error('MT5 bridge is not running'))
      return
    }
    const id = nextId++
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('MT5 bridge timed out'))
    }, 20000)
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value) },
      reject: (error) => { clearTimeout(timer); reject(error) },
    })
    try {
      child.stdin.write(JSON.stringify({ id, cmd, params }) + '\n')
    } catch (err) {
      clearTimeout(timer)
      pending.delete(id)
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  }))
}

function friendly(message: string): string {
  if (/MetaTrader5 Python package is not installed/i.test(message)) {
    return 'MetaTrader5 Python package not found. Run: py -m pip install MetaTrader5'
  }
  if (/No Python interpreter found/i.test(message)) {
    return 'Python was not found. Install Python 3.10+ or set SYNTX_PYTHON.'
  }
  if (/MetaTrader 5 is not running or is not ready/i.test(message)) {
    return 'MetaTrader 5 is not running, or the terminal is not ready. Open MT5, let it finish connecting, then retry.'
  }
  if (/No history/i.test(message)) {
    return message
  }
  return message
}

export async function syntrixStatus(): Promise<SyntXStatus> {
  try {
    const data = await call<any>('status')
    const ready = data?.reason === 'ready' && data?.terminal?.connected
    return {
      ok: ready,
      reason: ready ? 'ready' : 'no-syntx',
      message: ready
        ? `SyntX is live from MT5${data.account?.server ? ` · ${data.account.server}` : ''}. Read-only quotes and history.`
        : 'MT5 is reachable, but no SyntX symbols are visible in this terminal.',
      terminal: data?.terminal ?? null,
      account: data?.account ?? null,
      symbolCount: Number(data?.symbolCount ?? 0),
      syntCount: Number(data?.syntCount ?? 0),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const reason = /Python interpreter|MetaTrader5 Python package|No such file|not running or is not ready/i.test(message)
      ? 'setup'
      : 'error'
    return {
      ok: false,
      reason,
      message: friendly(message),
      error: message,
      terminal: null,
      account: null,
      symbolCount: 0,
      syntCount: 0,
    }
  }
}

export async function syntrixSymbols(): Promise<SyntXSymbol[]> {
  try {
    const data = await call<any>('symbols')
    return Array.isArray(data?.symbols) ? data.symbols : []
  } catch {
    return []
  }
}

export async function syntrixQuote(symbol: string) {
  const data = await call<any>('quote', { symbol })
  if (!data) throw new Error(`No quote for ${symbol}`)
  return data
}

export async function syntrixCandles(symbol: string, timeframe: string, limit: number): Promise<Candle[]> {
  const data = await call<any>('candles', { symbol, timeframe, limit })
  return Array.isArray(data?.candles) ? data.candles : []
}

export function stopSyntrixBridge(): void {
  if (child && child.exitCode === null) {
    try { child.kill() } catch { /* already gone */ }
  }
  child = null
  buffer = ''
  stderrTail = ''
  rejectAll(new Error('MT5 bridge closed'))
}