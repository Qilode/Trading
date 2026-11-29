import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import type { OptionChain, OptionContract, OptionExpiry, OptionsVenue } from '../../../shared/types'
import { useStore } from '../store'
import { fmtCompact, fmtPrice } from '../lib/format'

type Tab = 'chain' | 'strategy' | 'scanner'
type Leg = { kind: 'call' | 'put' | 'stock'; direction: 1 | -1; strike: number; premium: number }

const STRATEGIES = ['Long Call', 'Long Put', 'Covered Call', 'Bull Call Spread', 'Bear Put Spread', 'Straddle', 'Strangle', 'Iron Condor'] as const
type Strategy = typeof STRATEGIES[number]

function mid(c?: OptionContract): number {
  if (!c) return 0
  if (c.bid > 0 && c.ask > 0) return (c.bid + c.ask) / 2
  return c.last || 0
}

function payoffAt(legs: Leg[], spot: number, price: number, crypto = false): number {
  let total = 0
  for (const leg of legs) {
    if (leg.kind === 'stock') {
      total += leg.direction * (crypto ? (price - leg.premium) / price : price - leg.premium)
      continue
    }
    const raw = leg.kind === 'call' ? Math.max(0, price - leg.strike) : Math.max(0, leg.strike - price)
    const intrinsic = crypto ? raw / price : raw
    total += leg.direction * (intrinsic - leg.premium)
  }
  void spot
  return total
}

export function OptionsTerminal() {
  const open = useStore((s) => s.optionsOpen)
  const setOptions = useStore((s) => s.setOptions)
  const watchlist = useStore((s) => s.watchlist)
  const [tab, setTab] = useState<Tab>('chain')
  const [venue, setVenue] = useState<OptionsVenue>('nasdaq')
  const [underlying, setUnderlying] = useState('AAPL')
  const [expiries, setExpiries] = useState<OptionExpiry[]>([])
  const [expiry, setExpiry] = useState('')
  const [chain, setChain] = useState<OptionChain | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [selected, setSelected] = useState<{ call?: OptionContract; put?: OptionContract }>({})

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true); setError('')
    window.axiom.optionExpiries(venue, underlying)
      .then((list) => {
        if (cancelled) return
        setExpiries(list)
        setExpiry((current) => list.some((x) => x.value === current) ? current : (list[0]?.value ?? ''))
      })
      .catch((e) => { if (!cancelled) setError(String(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, venue, underlying])

  useEffect(() => {
    if (!open || !expiry) return
    let cancelled = false
    setLoading(true); setError('')
    window.axiom.optionChain(venue, underlying, expiry)
      .then((c) => { if (!cancelled) { setChain(c); setSelected({}) } })
      .catch((e) => { if (!cancelled) { setError(String(e)); setChain(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, venue, underlying, expiry, refresh])

  if (!open) return null

  const contracts = chain?.contracts ?? []
  const strikes = [...new Set(contracts.map((c) => c.strike))].sort((a, b) => a - b)
  const spot = chain?.spot || 0
  const atm = strikes.reduce((best, s) => Math.abs(s - spot) < Math.abs(best - spot) ? s : best, strikes[0] ?? 0)
  const byKey = (strike: number, side: 'call' | 'put') => contracts.find((c) => c.strike === strike && c.side === side)
  const select = (c: OptionContract) => setSelected((s) => ({ ...s, [c.side]: c }))

  const switchVenue = (v: OptionsVenue) => {
    setVenue(v)
    setUnderlying(v === 'okx' ? 'BTC-USD' : 'AAPL')
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOptions(false) }}>
      <div className="options-modal">
        <div className="settings-head">
          <h2>OPTIONS TERMINAL</h2>
          <button onClick={() => setOptions(false)}><X size={18} /></button>
        </div>
        <div className="options-controls">
          <div className="options-venue">
            {(['nasdaq', 'okx'] as const).map((v) => (
              <button key={v} className={venue === v ? 'active' : ''} onClick={() => switchVenue(v)}>{v === 'nasdaq' ? 'US EQUITIES · NASDAQ' : 'CRYPTO · OKX'}</button>
            ))}
          </div>
          <label>Underlying
            <input list="option-underlyings" value={underlying} onChange={(e) => setUnderlying(e.target.value.toUpperCase())} />
            <datalist id="option-underlyings">
              {(venue === 'okx' ? ['BTC-USD', 'ETH-USD', 'SOL-USD'] : watchlist.filter((w) => ['stock', 'etf', 'index'].includes(w.assetClass)).map((w) => w.symbol)).map((s) => <option key={s} value={s} />)}
            </datalist>
          </label>
          <label>Expiry
            <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              {!expiries.length && <option value="">No expiries</option>}
              {expiries.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
            </select>
          </label>
          <button className="options-refresh" onClick={() => setRefresh((r) => r + 1)}>Refresh</button>
          <div className="options-spot">Spot <b>{fmtPrice(spot, 2)}</b></div>
        </div>
        <div className="options-tabs">
          {(['chain', 'strategy', 'scanner'] as Tab[]).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t.toUpperCase()}</button>)}
        </div>
        <div className="options-body">
          {loading && <div className="options-loading">Loading option chain…</div>}
          {error && <div className="options-error">{error}</div>}
          {!loading && !error && !chain && <div className="options-empty">No chain loaded. Choose an underlying and expiry.</div>}
          {chain && tab === 'chain' && <ChainView chain={chain} strikes={strikes} atm={atm} selected={selected} onSelect={select} />}
          {chain && tab === 'strategy' && <StrategyView chain={chain} strikes={strikes} atm={atm} selected={selected} />}
          {chain && tab === 'scanner' && <ScannerView chain={chain} onSelect={(c) => { select(c); setTab('strategy') }} />}
        </div>
        <div className="options-foot">{chain?.note ?? 'Options analysis only — no order entry is available in this terminal.'}</div>
      </div>
    </div>
  )
}

function ChainView({ chain, strikes, atm, selected, onSelect }: {
  chain: OptionChain; strikes: number[]; atm: number
  selected: { call?: OptionContract; put?: OptionContract }
  onSelect: (c: OptionContract) => void
}) {
  const visible = strikes.filter((s) => Math.abs(s - chain.spot) <= chain.spot * 0.22).slice(0, 26)
  const find = (s: number, side: 'call' | 'put') => chain.contracts.find((c) => c.strike === s && c.side === side)
  return (
    <div className="chain-wrap">
      <ChainMetrics chain={chain} />
      <div className="chain-head">
        <span>CALL BID</span><span>CALL ASK</span><span>IV</span><span>VOL</span><span>OI</span>
        <span className="chain-strike">STRIKE</span>
        <span>OI</span><span>VOL</span><span>IV</span><span>PUT BID</span><span>PUT ASK</span>
      </div>
      <div className="chain-rows">
        {visible.map((strike) => {
          const c = find(strike, 'call'), p = find(strike, 'put')
          return <div className={`chain-row ${strike === atm ? 'atm' : ''}`} key={strike}>
            <span className="up">{c ? fmtPrice(c.bid, 2) : '—'}</span>
            <span>{c ? fmtPrice(c.ask, 2) : '—'}</span>
            <span>{c?.iv ? `${c.iv.toFixed(0)}%` : '—'}</span>
            <span>{c ? fmtCompact(c.volume) : '—'}</span>
            <span>{c ? fmtCompact(c.openInterest) : '—'}</span>
            <button className={`chain-strike ${selected.call?.strike === strike ? 'sel-call' : selected.put?.strike === strike ? 'sel-put' : ''}`} onClick={() => { if (c) onSelect(c) }}>{fmtPrice(strike, strike > 1000 ? 0 : 2)}</button>
            <span>{p ? fmtCompact(p.openInterest) : '—'}</span>
            <span>{p ? fmtCompact(p.volume) : '—'}</span>
            <span>{p?.iv ? `${p.iv.toFixed(0)}%` : '—'}</span>
            <span className="down">{p ? fmtPrice(p.bid, 2) : '—'}</span>
            <span>{p ? fmtPrice(p.ask, 2) : '—'}</span>
          </div>
        })}
        {!visible.length && <div className="options-empty">No strikes returned for this expiry.</div>}
      </div>
      <div className="options-hint">Click a strike to load the call into the strategy builder. Use the SCANNER tab to pick puts or high-activity contracts.</div>
    </div>
  )
}

function ChainMetrics({ chain }: { chain: OptionChain }) {
  const calls = chain.contracts.filter((c) => c.side === 'call')
  const puts = chain.contracts.filter((c) => c.side === 'put')
  const callVol = calls.reduce((a, c) => a + c.volume, 0)
  const putVol = puts.reduce((a, c) => a + c.volume, 0)
  const callOi = calls.reduce((a, c) => a + c.openInterest, 0)
  const putOi = puts.reduce((a, c) => a + c.openInterest, 0)
  const strikes = [...new Set(chain.contracts.map((c) => c.strike))].sort((a, b) => a - b)
  let maxPain = strikes[0] ?? 0
  let minPain = Infinity
  for (const k of strikes) {
    let pain = 0
    for (const c of chain.contracts) {
      const w = c.openInterest || c.volume
      pain += c.side === 'call' ? w * Math.max(0, k - c.strike) : w * Math.max(0, c.strike - k)
    }
    if (pain < minPain) { minPain = pain; maxPain = k }
  }
  const ivPoints = calls.filter((c) => c.iv && c.iv > 0).sort((a, b) => a.strike - b.strike).slice(0, 30)
  return (
    <div className="chain-metrics">
      <div><span>Put/Call volume</span><b className={(putVol / (callVol || 1)) > 1 ? 'down' : 'up'}>{(putVol / (callVol || 1)).toFixed(2)}</b></div>
      <div><span>Put/Call OI</span><b>{(putOi / (callOi || 1)).toFixed(2)}</b></div>
      <div><span>Max pain</span><b className="warn">{fmtPrice(maxPain, 2)}</b></div>
      <div><span>Contracts</span><b>{chain.contracts.length}</b></div>
      <div className="chain-skew">
        <span>IV skew (calls)</span>
        {ivPoints.length > 1 ? <svg viewBox="0 0 200 40" preserveAspectRatio="none">
          <polyline fill="none" stroke="#22d3ee" strokeWidth={1.5} points={ivPoints.map((p, i) => `${(i / (ivPoints.length - 1)) * 200},${40 - Math.min(38, (p.iv ?? 0) / 2)}`).join(' ')} />
        </svg> : <b>—</b>}
      </div>
    </div>
  )
}

function StrategyView({ chain, strikes, atm, selected }: {
  chain: OptionChain; strikes: number[]; atm: number
  selected: { call?: OptionContract; put?: OptionContract }
}) {
  const [strategy, setStrategy] = useState<Strategy>('Long Call')
  const [k1, setK1] = useState(atm)
  const [k2, setK2] = useState(atm)
  const [k3, setK3] = useState(atm)
  const [k4, setK4] = useState(atm)
  useEffect(() => {
    setK1(selected.call?.strike ?? atm)
    setK2(atm)
    setK3(atm)
    setK4(atm)
  }, [atm, selected.call?.strike])

  const opt = (strike: number, side: 'call' | 'put') => chain.contracts.find((c) => c.strike === strike && c.side === side)
  const legs = useMemo<Leg[]>(() => {
    const c1 = mid(opt(k1, 'call')), p1 = mid(opt(k1, 'put'))
    const c2 = mid(opt(k2, 'call')), p2 = mid(opt(k2, 'put'))
    const c3 = mid(opt(k3, 'call')), p3 = mid(opt(k3, 'put'))
    const c4 = mid(opt(k4, 'call')), p4 = mid(opt(k4, 'put'))
    switch (strategy) {
      case 'Long Call': return [{ kind: 'call', direction: 1, strike: k1, premium: c1 }]
      case 'Long Put': return [{ kind: 'put', direction: 1, strike: k1, premium: p1 }]
      case 'Covered Call': return [{ kind: 'stock', direction: 1, strike: 0, premium: chain.spot }, { kind: 'call', direction: -1, strike: k1, premium: c1 }]
      case 'Bull Call Spread': return [{ kind: 'call', direction: 1, strike: k1, premium: c1 }, { kind: 'call', direction: -1, strike: k2, premium: c2 }]
      case 'Bear Put Spread': return [{ kind: 'put', direction: 1, strike: k2, premium: p2 }, { kind: 'put', direction: -1, strike: k1, premium: p1 }]
      case 'Straddle': return [{ kind: 'call', direction: 1, strike: k1, premium: c1 }, { kind: 'put', direction: 1, strike: k1, premium: p1 }]
      case 'Strangle': return [{ kind: 'call', direction: 1, strike: k2, premium: c2 }, { kind: 'put', direction: 1, strike: k1, premium: p1 }]
      case 'Iron Condor': return [
        { kind: 'put', direction: 1, strike: k4, premium: p4 }, { kind: 'put', direction: -1, strike: k1, premium: p1 },
        { kind: 'call', direction: -1, strike: k2, premium: c2 }, { kind: 'call', direction: 1, strike: k3, premium: c3 },
      ]
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategy, k1, k2, k3, k4, chain])

  const low = chain.spot * 0.7, high = chain.spot * 1.3
  const points = Array.from({ length: 81 }, (_, i) => {
    const price = low + ((high - low) * i) / 80
    return { price, pnl: payoffAt(legs, chain.spot, price, chain.venue === 'okx') }
  })
  const pnls = points.map((p) => p.pnl)
  const maxProfit = Math.max(...pnls), maxLoss = Math.min(...pnls)
  const breakevens: number[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    if (a.pnl <= 0 && b.pnl > 0 || a.pnl >= 0 && b.pnl < 0) breakevens.push((a.price + b.price) / 2)
  }
  const netDebit = legs.reduce((a, l) => a - l.direction * l.premium, 0)
  const minP = Math.min(...pnls, 0), maxP = Math.max(...pnls, 1)
  const y = (v: number) => 150 - ((v - minP) / (maxP - minP)) * 140
  const zeroY = y(0), spotX = ((chain.spot - low) / (high - low)) * 560

  return (
    <div className="strategy-wrap">
      <div className="strategy-form">
        <h3>STRATEGY BUILDER</h3>
        <label>Strategy<select value={strategy} onChange={(e) => setStrategy(e.target.value as Strategy)}>{STRATEGIES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <div className="strategy-strikes">
          <label>Strike 1<input type="number" step="any" value={k1} onChange={(e) => setK1(Number(e.target.value))} /></label>
          <label>Strike 2<input type="number" step="any" value={k2} onChange={(e) => setK2(Number(e.target.value))} /></label>
          <label>Strike 3<input type="number" step="any" value={k3} onChange={(e) => setK3(Number(e.target.value))} /></label>
          <label>Strike 4<input type="number" step="any" value={k4} onChange={(e) => setK4(Number(e.target.value))} /></label>
        </div>
        <div className="strategy-legs">
          {legs.map((l, i) => <div key={i}>{l.direction > 0 ? '+' : '−'} {l.kind.toUpperCase()} {l.strike ? `@ ${fmtPrice(l.strike, 2)}` : ''} <span>{fmtPrice(l.premium, 2)}</span></div>)}
        </div>
        <div className="strategy-metrics">
          <div><span>Net debit {chain.venue === 'okx' ? '(BTC)' : '(USD)'}</span><b>{fmtPrice(netDebit, chain.venue === 'okx' ? 4 : 2)}</b></div>
          <div><span>Max profit</span><b className="up">{fmtPrice(maxProfit, 2)}</b></div>
          <div><span>Max loss</span><b className="down">{fmtPrice(maxLoss, 2)}</b></div>
          <div><span>R : R</span><b>{Math.abs(maxLoss) ? (maxProfit / Math.abs(maxLoss)).toFixed(2) : '∞'}</b></div>
          <div><span>Breakeven</span><b>{breakevens.length ? breakevens.map((b) => fmtPrice(b, 2)).join(' / ') : '—'}</b></div>
        </div>
        <div className="options-hint">{chain.venue === 'okx'
          ? 'OKX premiums are BTC-quoted; crypto payoff is normalized to price-relative units (contract multiplier cancels in R:R). Indicative only.'
          : 'Payoff at expiry. Mid prices from the loaded chain; no fees or early exercise.'}</div>
      </div>
      <div className="payoff-chart">
        <h3>PAYOFF AT EXPIRY</h3>
        <svg viewBox="0 0 560 160" preserveAspectRatio="none">
          <line x1={0} y1={zeroY} x2={560} y2={zeroY} stroke="#334155" strokeDasharray="4 4" />
          <line x1={spotX} y1={0} x2={spotX} y2={160} stroke="#f5a524" strokeWidth={1} strokeDasharray="3 3" />
          <polyline fill="none" stroke={maxProfit + maxLoss >= 0 ? '#26d0a4' : '#f2555a'} strokeWidth={2}
            points={points.map((p) => `${((p.price - low) / (high - low)) * 560},${y(p.pnl)}`).join(' ')} />
          {breakevens.map((b, i) => <circle key={i} cx={((b - low) / (high - low)) * 560} cy={zeroY} r={3} fill="#22d3ee" />)}
        </svg>
        <div className="payoff-axis"><span>{fmtPrice(low, 0)}</span><span>Spot {fmtPrice(chain.spot, 2)}</span><span>{fmtPrice(high, 0)}</span></div>
      </div>
    </div>
  )
}

function ScannerView({ chain, onSelect }: { chain: OptionChain; onSelect: (c: OptionContract) => void }) {
  const [minVol, setMinVol] = useState('0')
  const [side, setSide] = useState<'all' | 'call' | 'put'>('all')
  const rows = useMemo(() => chain.contracts
    .filter((c) => c.volume >= Number(minVol || 0))
    .filter((c) => side === 'all' || c.side === side)
    .filter((c) => Math.abs(c.strike - chain.spot) <= chain.spot * 0.2)
    .map((c) => ({ ...c, activity: c.openInterest ? c.volume / c.openInterest : 0 }))
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 40), [chain, minVol, side])
  return (
    <div className="scanner-view">
      <div className="scanner-controls">
        <label>Min volume<input type="number" value={minVol} onChange={(e) => setMinVol(e.target.value)} /></label>
        <div className="scanner-filters">
          {(['all', 'call', 'put'] as const).map((s) => <button key={s} className={side === s ? 'active' : ''} onClick={() => setSide(s)}>{s}</button>)}
        </div>
        <span className="tools-note">{rows.length} contracts · click to build a strategy</span>
      </div>
      <div className="opt-scan-head"><span>SYMBOL</span><span>SIDE</span><span>STRIKE</span><span>BID/ASK</span><span>VOL</span><span>OI</span><span>VOL/OI</span><span>IV</span><span>DELTA</span></div>
      <div className="opt-scan-rows">
        {rows.map((c) => <div className="opt-scan-row" key={c.symbol} onClick={() => onSelect(c)}>
          <span>{c.symbol}</span><span className={c.side === 'call' ? 'up' : 'down'}>{c.side.toUpperCase()}</span>
          <span>{fmtPrice(c.strike, 2)}</span><span>{fmtPrice(c.bid, 2)} / {fmtPrice(c.ask, 2)}</span>
          <span>{fmtCompact(c.volume)}</span><span>{fmtCompact(c.openInterest)}</span>
          <span>{c.activity.toFixed(2)}</span><span>{c.iv ? `${c.iv.toFixed(1)}%` : '—'}</span>
          <span>{c.delta != null ? c.delta.toFixed(3) : '—'}</span>
        </div>)}
        {!rows.length && <div className="options-empty">No contracts match these filters.</div>}
      </div>
    </div>
  )
}
