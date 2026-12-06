import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { useStore } from '../store'
import { fmtDateTime, fmtPct, fmtPrice } from '../lib/format'
import { PINE_EXAMPLES, runPine } from '../lib/pine'

type Tab = 'risk' | 'pivots' | 'fib' | 'scanner' | 'tester' | 'performance' | 'pine' | 'export'
const TABS: { id: Tab; label: string }[] = [
  { id: 'risk', label: 'Risk / Size' }, { id: 'pivots', label: 'Pivot Points' }, { id: 'fib', label: 'Fibonacci' },
  { id: 'scanner', label: 'Scanner' }, { id: 'tester', label: 'Strategy Tester' },
  { id: 'performance', label: 'Performance' }, { id: 'pine', label: 'Pine Scripts' }, { id: 'export', label: 'Export' },
]

function ema(values: number[], period: number): number[] {
  const out: number[] = []
  const k = 2 / (period + 1)
  values.forEach((v, i) => out.push(i === 0 ? v : v * k + out[i - 1] * (1 - k)))
  return out
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return <div className="tools-empty">Not enough data</div>
  const min = Math.min(...values), max = Math.max(...values)
  const span = max - min || 1
  const w = 560, h = 90
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / span) * (h - 10) - 5}`).join(' ')
  return (
    <svg className="tools-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} />
      <line x1={0} y1={h - ((0 - min) / span) * (h - 10) - 5} x2={w} y2={h - ((0 - min) / span) * (h - 10) - 5} stroke="#334155" strokeDasharray="4 4" />
    </svg>
  )
}

export function ToolsModal() {
  const open = useStore((s) => s.toolsOpen)
  const setTools = useStore((s) => s.setTools)
  const [tab, setTab] = useState<Tab>('risk')
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setTools(false) }}>
      <div className="tools-modal">
        <div className="settings-head">
          <h2>TRADING TOOLKIT</h2>
          <button onClick={() => setTools(false)}><X size={18} /></button>
        </div>
        <div className="tools-tabs">
          {TABS.map((t) => <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>
        <div className="tools-body">
          {tab === 'risk' && <RiskTab />}
          {tab === 'pivots' && <PivotsTab />}
          {tab === 'fib' && <FibTab />}
          {tab === 'scanner' && <ScannerTab />}
          {tab === 'tester' && <TesterTab />}
          {tab === 'performance' && <PerformanceTab />}
          {tab === 'pine' && <PineTab />}
          {tab === 'export' && <ExportTab />}
        </div>
      </div>
    </div>
  )
}

function RiskTab() {
  const precision = useStore((s) => s.precision)
  const symbol = useStore((s) => s.symbol)
  const [account, setAccount] = useState('10000')
  const [riskPct, setRiskPct] = useState('1')
  const [entry, setEntry] = useState('')
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const a = Number(account), r = Number(riskPct), e = Number(entry), s = Number(stop), t = Number(target)
  const riskAmount = Number.isFinite(a) && Number.isFinite(r) ? (a * r) / 100 : 0
  const perUnit = Number.isFinite(e) && Number.isFinite(s) ? Math.abs(e - s) : 0
  const size = perUnit > 0 ? riskAmount / perUnit : 0
  const reward = Number.isFinite(t) && perUnit > 0 ? Math.abs(t - e) * size : 0
  const rr = riskAmount > 0 ? reward / riskAmount : 0
  return (
    <div className="tools-grid">
      <div className="tools-form">
        <h3>POSITION SIZING · {symbol}</h3>
        {[['Account size', account, setAccount], ['Risk %', riskPct, setRiskPct], ['Entry', entry, setEntry], ['Stop loss', stop, setStop], ['Take profit', target, setTarget]].map(([label, value, set]) => (
          <label key={label as string}>{label as string}<input type="number" step="any" value={value as string} onChange={(ev) => (set as (v: string) => void)(ev.target.value)} /></label>
        ))}
      </div>
      <div className="tools-results">
        <h3>OUTPUT</h3>
        <div className="tools-stat"><span>Risk amount</span><b>{fmtPrice(riskAmount, 2)}</b></div>
        <div className="tools-stat"><span>Position size</span><b>{fmtPrice(size, 4)}</b></div>
        <div className="tools-stat"><span>Notional</span><b>{fmtPrice(size * (Number.isFinite(e) ? e : 0), 2)}</b></div>
        <div className="tools-stat"><span>Reward</span><b className="up">{fmtPrice(reward, 2)}</b></div>
        <div className="tools-stat"><span>R : R</span><b className={rr >= 2 ? 'up' : rr >= 1 ? '' : 'down'}>{rr.toFixed(2)} : 1</b></div>
        <div className="tools-note">Size = (account × risk%) ÷ (entry − stop). All calculations stay on this machine.</div>
      </div>
    </div>
  )
}

function PivotsTab() {
  const candles = useStore((s) => s.candles)
  const precision = useStore((s) => s.precision)
  const last = candles.at(-1)
  const h = last?.high ?? 0, l = last?.low ?? 0, c = last?.close ?? 0
  const p = (h + l + c) / 3
  const classic: [string, number][] = [
    ['R3', h + 2 * (p - l)], ['R2', p + (h - l)], ['R1', 2 * p - l], ['P', p],
    ['S1', 2 * p - h], ['S2', p - (h - l)], ['S3', l - 2 * (h - p)],
  ]
  const fib: [string, number][] = [
    ['R3', p + (h - l)], ['R2', p + 0.618 * (h - l)], ['R1', p + 0.382 * (h - l)], ['P', p],
    ['S1', p - 0.382 * (h - l)], ['S2', p - 0.618 * (h - l)], ['S3', p - (h - l)],
  ]
  return (
    <div>
      <h3>PIVOT POINTS · last completed bar</h3>
      <div className="tools-note">H {fmtPrice(h, precision)} · L {fmtPrice(l, precision)} · C {fmtPrice(c, precision)}</div>
      <div className="pivot-cols">
        {[['Classic', classic], ['Fibonacci', fib]].map(([name, rows]) => (
          <div key={name as string} className="pivot-table">
            <h4>{name as string}</h4>
            {(rows as [string, number][]).map(([k, v]) => (
              <div className={`pivot-row ${k === 'P' ? 'poc' : k.startsWith('R') ? 'up' : 'down'}`} key={k}><span>{k}</span><b>{fmtPrice(v, precision)}</b></div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function FibTab() {
  const candles = useStore((s) => s.candles)
  const precision = useStore((s) => s.precision)
  const last = candles.at(-1)
  const [high, setHigh] = useState(String(last?.high ?? ''))
  const [low, setLow] = useState(String(last?.low ?? ''))
  const hi = Number(high), lo = Number(low)
  const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618]
  return (
    <div>
      <h3>FIBONACCI RETRACEMENT</h3>
      <div className="fib-inputs">
        <label>Swing high<input type="number" step="any" value={high} onChange={(e) => setHigh(e.target.value)} /></label>
        <label>Swing low<input type="number" step="any" value={low} onChange={(e) => setLow(e.target.value)} /></label>
      </div>
      <div className="fib-list">
        {levels.map((level) => {
          const price = hi - (hi - lo) * level
          return <div className={`fib-row ${level === 0.618 ? 'poc' : ''}`} key={level}><span>{(level * 100).toFixed(1)}%</span><b>{fmtPrice(price, precision)}</b><div className="fib-bar" style={{ width: `${Math.min(100, Math.abs(level) * 60)}%` }} /></div>
        })}
      </div>
    </div>
  )
}

function ScannerTab() {
  const watchlist = useStore((s) => s.watchlist)
  const tickers = useStore((s) => s.tickers)
  const precision = useStore((s) => s.precision)
  const selectInstrument = useStore((s) => s.selectInstrument)
  const [minMove, setMinMove] = useState('0')
  const [direction, setDirection] = useState<'all' | 'gainers' | 'losers'>('all')
  const rows = useMemo(() => watchlist
    .map((i) => ({ inst: i, t: tickers[`${i.venue}:${i.symbol}`] }))
    .filter((r) => r.t && Math.abs(r.t.changePct) >= Number(minMove || 0))
    .filter((r) => direction === 'all' || (direction === 'gainers' ? (r.t?.changePct ?? 0) >= 0 : (r.t?.changePct ?? 0) < 0))
    .sort((a, b) => Math.abs(b.t?.changePct ?? 0) - Math.abs(a.t?.changePct ?? 0)), [watchlist, tickers, minMove, direction])
  return (
    <div>
      <h3>MARKET SCANNER</h3>
      <div className="scanner-controls">
        <label>Min move %<input type="number" step="any" value={minMove} onChange={(e) => setMinMove(e.target.value)} /></label>
        <div className="scanner-filters">
          {(['all', 'gainers', 'losers'] as const).map((d) => <button key={d} className={direction === d ? 'active' : ''} onClick={() => setDirection(d)}>{d}</button>)}
        </div>
        <span className="tools-note">{rows.length} matches</span>
      </div>
      <div className="scanner-table">
        <div className="scanner-head"><span>SYMBOL</span><span>LAST</span><span>CHG%</span><span>VOLUME</span><span /></div>
        {rows.map(({ inst, t }) => (
          <div className="scanner-row" key={`${inst.venue}:${inst.symbol}`}>
            <span>{inst.symbol}<small>{inst.assetClass}</small></span>
            <b>{fmtPrice(t?.price, precision)}</b>
            <b className={(t?.changePct ?? 0) >= 0 ? 'up' : 'down'}>{fmtPct(t?.changePct)}</b>
            <span>{fmtPrice(t?.volume ?? 0, 0)}</span>
            <button onClick={() => { void selectInstrument(inst); useStore.getState().setTools(false) }}>Open</button>
          </div>
        ))}
        {!rows.length && <div className="tools-empty">No quotes match. Watchlist prices stream from connected venues.</div>}
      </div>
    </div>
  )
}

function TesterTab() {
  const candles = useStore((s) => s.candles)
  const symbol = useStore((s) => s.symbol)
  const precision = useStore((s) => s.precision)
  const [fast, setFast] = useState('10')
  const [slow, setSlow] = useState('30')
  const result = useMemo(() => {
    const closes = candles.map((c) => c.close)
    const f = ema(closes, Math.max(2, Number(fast) || 10))
    const s = ema(closes, Math.max(3, Number(slow) || 30))
    let pos = 0, entry = 0
    const trades: number[] = []
    const equity: number[] = []
    let balance = 0
    for (let i = 0; i < closes.length; i++) {
      if (i > 0 && f[i - 1] <= s[i - 1] && f[i] > s[i] && pos === 0) { pos = 1; entry = closes[i] }
      else if (i > 0 && f[i - 1] >= s[i - 1] && f[i] < s[i] && pos === 1) {
        trades.push(closes[i] - entry); balance += closes[i] - entry; pos = 0
      }
      equity.push(balance + (pos ? closes[i] - entry : 0))
    }
    if (pos) { trades.push(closes.at(-1)! - entry); balance += closes.at(-1)! - entry }
    const wins = trades.filter((t) => t > 0)
    const losses = trades.filter((t) => t <= 0)
    const grossWin = wins.reduce((a, b) => a + b, 0)
    const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0))
    return { trades, wins: wins.length, losses: losses.length, net: balance, profitFactor: grossLoss ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0, equity }
  }, [candles, fast, slow])
  return (
    <div>
      <h3>EMA CROSSOVER STRATEGY TESTER · {symbol}</h3>
      <div className="scanner-controls">
        <label>Fast EMA<input type="number" value={fast} onChange={(e) => setFast(e.target.value)} /></label>
        <label>Slow EMA<input type="number" value={slow} onChange={(e) => setSlow(e.target.value)} /></label>
        <span className="tools-note">{candles.length} bars tested · close-only, no fees/slippage</span>
      </div>
      <div className="tools-stat-row">
        <div className="tools-stat"><span>Trades</span><b>{result.trades.length}</b></div>
        <div className="tools-stat"><span>Win rate</span><b className="up">{result.trades.length ? ((result.wins / result.trades.length) * 100).toFixed(1) : '0'}%</b></div>
        <div className="tools-stat"><span>Net P&L</span><b className={result.net >= 0 ? 'up' : 'down'}>{fmtPrice(result.net, precision)}</b></div>
        <div className="tools-stat"><span>Profit factor</span><b>{Number.isFinite(result.profitFactor) ? result.profitFactor.toFixed(2) : '∞'}</b></div>
      </div>
      <Sparkline values={result.equity} color={result.net >= 0 ? '#26d0a4' : '#f2555a'} />
    </div>
  )
}

function PerformanceTab() {
  const journal = useStore((s) => s.journal)
  const wins = journal.filter((j) => j.pnl > 0)
  const losses = journal.filter((j) => j.pnl <= 0)
  const grossWin = wins.reduce((a, j) => a + j.pnl, 0)
  const grossLoss = Math.abs(losses.reduce((a, j) => a + j.pnl, 0))
  const net = journal.reduce((a, j) => a + j.pnl, 0)
  const equity: number[] = []
  let run = 0
  ;[...journal].reverse().forEach((j) => { run += j.pnl; equity.push(run) })
  return (
    <div>
      <h3>JOURNAL PERFORMANCE</h3>
      <div className="tools-stat-row">
        <div className="tools-stat"><span>Trades</span><b>{journal.length}</b></div>
        <div className="tools-stat"><span>Win rate</span><b className="up">{journal.length ? ((wins.length / journal.length) * 100).toFixed(1) : '0'}%</b></div>
        <div className="tools-stat"><span>Net P&L</span><b className={net >= 0 ? 'up' : 'down'}>{fmtPrice(net, 2)}</b></div>
        <div className="tools-stat"><span>Profit factor</span><b>{grossLoss ? (grossWin / grossLoss).toFixed(2) : grossWin > 0 ? '∞' : '0'}</b></div>
        <div className="tools-stat"><span>Avg win</span><b className="up">{fmtPrice(wins.length ? grossWin / wins.length : 0, 2)}</b></div>
        <div className="tools-stat"><span>Avg loss</span><b className="down">{fmtPrice(losses.length ? -grossLoss / losses.length : 0, 2)}</b></div>
      </div>
      <Sparkline values={equity.length ? equity : [0, 0]} color={net >= 0 ? '#26d0a4' : '#f2555a'} />
    </div>
  )
}

function PineTab() {
  const scripts = useStore((s) => s.pineScripts)
  const active = useStore((s) => s.activePine)
  const savePine = useStore((s) => s.savePine)
  const deletePine = useStore((s) => s.deletePine)
  const togglePine = useStore((s) => s.togglePine)
  const candles = useStore((s) => s.candles)
  const timeframe = useStore((s) => s.timeframe)
  const toast = useStore((s) => s.toast)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [check, setCheck] = useState('')

  const selected = scripts.find((p) => p.id === selectedId && p.id !== '__new__')
  useEffect(() => {
    if (!selectedId && scripts.length) setSelectedId(scripts[0].id)
  }, [scripts.length, selectedId])
  useEffect(() => {
    if (selected) { setName(selected.name); setCode(selected.code) }
    else if (!selectedId) { setName(''); setCode('') }
    setCheck('')
  }, [selected?.id])

  const newScript = () => {
    setSelectedId('__new__')
    setName('My Pine Indicator')
    setCode(PINE_EXAMPLES['EMA Trend'])
    setCheck('')
  }
  const doSave = () => {
    if (!code.trim()) { toast('Paste or write a script first', 'error'); return }
    const id = savePine(selected?.id ?? null, name, code)
    setSelectedId(id)
  }
  const doCheck = () => {
    const result = runPine(code, candles, timeframe)
    const draws = result.drawings?.length ?? 0
    const dash = result.dashboard ? ` · ${result.dashboard.bias} / ${result.dashboard.status}` : ''
    setCheck(result.error
      ? `ERROR: ${result.error}`
      : `OK · ${result.plots.length} plot(s) · ${draws} drawing(s)${dash} · ${result.overlay ? 'price pane' : 'own pane'}`)
  }

  return (
    <div className="pine-workspace">
      <div className="pine-list">
        <h3>SAVED SCRIPTS</h3>
        <button className="pine-new" onClick={newScript}>+ New script</button>
        {scripts.map((p) => (
          <div key={p.id} className={`pine-item ${selected?.id === p.id ? 'active' : ''}`} onClick={() => setSelectedId(p.id)}>
            <div><b>{p.name}</b><small>{p.code.split('\n').length} lines · {new Date(p.updatedAt).toLocaleDateString()}</small></div>
            <button title={active.includes(p.id) ? 'Remove from chart' : 'Add to chart'} className={active.includes(p.id) ? 'on' : ''} onClick={(e) => { e.stopPropagation(); togglePine(p.id) }}>
              {active.includes(p.id) ? 'CHARTED' : 'ADD'}
            </button>
            <button title="Delete script" className="pine-delete" onClick={(e) => { e.stopPropagation(); deletePine(p.id); if (selectedId === p.id) setSelectedId(null) }}>×</button>
          </div>
        ))}
        {!scripts.length && <div className="tools-empty">No saved scripts yet.</div>}
      </div>
      <div className="pine-editor">
        <h3>EDITOR · Pine v5 subset</h3>
        <div className="pine-editor-row">
          <input value={name} placeholder="Indicator name" onChange={(e) => setName(e.target.value)} />
          <button onClick={doSave}>Save</button>
          <button onClick={doCheck}>Check script</button>
          <button className={selected && active.includes(selected.id) ? 'on' : ''} disabled={!selected} onClick={() => selected && togglePine(selected.id)}>
            {selected && active.includes(selected.id) ? 'Remove from chart' : 'Add to chart'}
          </button>
        </div>
        <textarea spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder={'indicator("My Study", overlay=true)\nplot(ta.ema(close, 21))'} />
        <div className={`pine-check ${check.startsWith('ERROR') ? 'bad' : ''}`}>{check || 'Supported: indicator(), plot(), hline(), ta.sma/ema/wma/rsi/atr/highest/lowest/crossover/crossunder/change/roc/stdev/vwap, math.*, color.*, input(). Variables use let-style declarations.'}</div>
        <div className="pine-examples">
          <span>Load example:</span>
          {Object.keys(PINE_EXAMPLES).map((k) => <button key={k} onClick={() => { setSelectedId('__new__'); setName(k); setCode(PINE_EXAMPLES[k as keyof typeof PINE_EXAMPLES]); setCheck('') }}>{k}</button>)}
        </div>
      </div>
    </div>
  )
}

function ExportTab() {
  const candles = useStore((s) => s.candles)
  const symbol = useStore((s) => s.symbol)
  const timeframe = useStore((s) => s.timeframe)
  const toast = useStore((s) => s.toast)
  const exportCsv = async () => {
    const header = 'time_utc,datetime,open,high,low,close,volume\n'
    const rows = candles.map((c) => `${c.time},${new Date(c.time * 1000).toISOString()},${c.open},${c.high},${c.low},${c.close},${c.volume}`).join('\n')
    const path = await window.axiom.saveText(`${symbol}-${timeframe}-candles.csv`, header + rows)
    if (path) toast(`Candles exported to ${path}`, 'success')
  }
  const exportChart = async () => {
    const layers = [...document.querySelectorAll('.chart-host canvas')] as HTMLCanvasElement[]
    if (!layers.length) { toast('No chart canvas found', 'error'); return }
    const canvas = document.createElement('canvas')
    canvas.width = layers[0].width; canvas.height = layers[0].height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    layers.forEach((layer) => ctx.drawImage(layer, 0, 0))
    const path = await window.axiom.saveImage(`${symbol}-${timeframe}-chart.png`, canvas.toDataURL('image/png'))
    if (path) toast(`Chart image exported to ${path}`, 'success')
  }
  return (
    <div>
      <h3>EXPORT</h3>
      <div className="export-actions">
        <button onClick={() => void exportCsv()}>Export {candles.length} candles as CSV</button>
        <button onClick={() => void exportChart()}>Save chart as PNG</button>
        <button onClick={() => void useStore.getState().exportWorkspace()}>Export workspace JSON</button>
        <button onClick={() => void useStore.getState().importWorkspace()}>Import workspace JSON</button>
      </div>
      <div className="tools-note">Exports use a native save dialog and never leave this machine. Last bar time: {candles.length ? fmtDateTime(candles.at(-1)!.time) : '—'}</div>
    </div>
  )
}
