import { useEffect, useState } from 'react'
import { Bell, BookOpen, Code2, Layers, Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { INDICATOR_TYPES, type IndicatorType } from '../lib/indicators'
import { fmtDateTime, fmtPrice } from '../lib/format'

type Tab = 'journal' | 'alerts' | 'scripts' | 'indicators'

export function BottomDock() {
  const panels = useStore((s) => s.panels)
  const togglePanel = useStore((s) => s.togglePanel)
  const [tab, setTab] = useState<Tab>('journal')
  const activeTabs = (['journal', 'alerts', 'scripts', 'indicators'] as Tab[]).filter((t) => panels[t])
  const visible = activeTabs.length > 0

  useEffect(() => {
    if (activeTabs.length && !activeTabs.includes(tab)) setTab(activeTabs[0])
  }, [activeTabs.join(','), tab]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible) return null
  return (
    <section className="bottom-dock">
      <div className="dock-tabs">
        {activeTabs.map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'journal' ? <BookOpen size={13} /> : t === 'alerts' ? <Bell size={13} /> : t === 'scripts' ? <Code2 size={13} /> : <Layers size={13} />}
            {t.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="dock-body">
        {tab === 'journal' && <JournalTab />}
        {tab === 'alerts' && <AlertsTab />}
        {tab === 'scripts' && <ScriptsTab />}
        {tab === 'indicators' && <IndicatorsTab />}
      </div>
      <button className="dock-close" title="Close dock" onClick={() => togglePanel(tab)}>×</button>
    </section>
  )
}

function JournalTab() {
  const addJournal = useStore((s) => s.addJournal)
  const removeJournal = useStore((s) => s.removeJournal)
  const journal = useStore((s) => s.journal)
  const symbol = useStore((s) => s.symbol)
  const precision = useStore((s) => s.precision)
  const [side, setSide] = useState<'long' | 'short'>('long')
  const [entry, setEntry] = useState('')
  const [exit, setExit] = useState('')
  const [size, setSize] = useState('')
  const [tags, setTags] = useState('')
  const [note, setNote] = useState('')

  const e = Number(entry), x = Number(exit), q = Number(size)
  const pnl = Number.isFinite(e) && Number.isFinite(x) && Number.isFinite(q) ? (x - e) * q * (side === 'long' ? 1 : -1) : 0

  return (
    <div className="dock-split">
      <form className="dock-form" onSubmit={(ev) => {
        ev.preventDefault()
        if (!Number.isFinite(e) || !Number.isFinite(x) || !Number.isFinite(q) || q <= 0) return
        addJournal({ symbol, side, entry: e, exit: x, size: q, pnl, tags, note })
        setEntry(''); setExit(''); setSize(''); setNote(''); setTags('')
      }}>
        <div className="form-title">NEW TRADE · {symbol}</div>
        <div className="form-grid">
          <select value={side} onChange={(ev) => setSide(ev.target.value as 'long' | 'short')}>
            <option value="long">LONG</option><option value="short">SHORT</option>
          </select>
          <input placeholder="Entry" type="number" step="any" value={entry} onChange={(ev) => setEntry(ev.target.value)} />
          <input placeholder="Exit" type="number" step="any" value={exit} onChange={(ev) => setExit(ev.target.value)} />
          <input placeholder="Size" type="number" step="any" value={size} onChange={(ev) => setSize(ev.target.value)} />
          <input placeholder="Tags (comma separated)" value={tags} onChange={(ev) => setTags(ev.target.value)} />
          <input placeholder="Setup note" value={note} onChange={(ev) => setNote(ev.target.value)} />
          <button type="submit" className="primary-btn">Save trade <b className={pnl >= 0 ? 'up' : 'down'}>{fmtPrice(pnl, 2)}</b></button>
        </div>
      </form>
      <div className="dock-table">
        <div className="dock-table-head"><span>SYMBOL</span><span>SIDE</span><span>ENTRY</span><span>EXIT</span><span>SIZE</span><span>P&L</span><span>TAGS</span><span /></div>
        <div className="dock-table-scroll">
          {journal.length ? journal.map((j) => (
            <div className="dock-table-row" key={j.id}>
              <span>{j.symbol}</span><span className={j.side === 'long' ? 'up' : 'down'}>{j.side.toUpperCase()}</span>
              <span>{fmtPrice(j.entry, precision)}</span><span>{fmtPrice(j.exit, precision)}</span>
              <span>{j.size}</span><span className={j.pnl >= 0 ? 'up' : 'down'}>{fmtPrice(j.pnl, 2)}</span>
              <span title={j.note}>{j.tags || '—'}</span>
              <button onClick={() => removeJournal(j.id)}><Trash2 size={12} /></button>
            </div>
          )) : <div className="dock-empty">No trades logged yet. Journal every setup to build your edge.</div>}
        </div>
      </div>
    </div>
  )
}

function AlertsTab() {
  const alerts = useStore((s) => s.alerts)
  const addAlert = useStore((s) => s.addAlert)
  const removeAlert = useStore((s) => s.removeAlert)
  const tickers = useStore((s) => s.tickers)
  const venue = useStore((s) => s.venue)
  const symbol = useStore((s) => s.symbol)
  const price = tickers[`${venue}:${symbol}`]?.price ?? 0
  const [target, setTarget] = useState('')

  return (
    <div className="dock-split">
      <form className="dock-form" onSubmit={(e) => { e.preventDefault(); const p = Number(target); if (p > 0) { addAlert('above', p); setTarget('') } }}>
        <div className="form-title">PRICE ALERT · {symbol} @ {fmtPrice(price)}</div>
        <div className="form-grid">
          <input placeholder="Target price" type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} />
          <button type="button" className="primary-btn" onClick={() => { const p = Number(target) || price; if (p) addAlert('above', p) }}>Alert above</button>
          <button type="button" className="primary-btn down-btn" onClick={() => { const p = Number(target) || price; if (p) addAlert('below', p) }}>Alert below</button>
        </div>
        <div className="form-hint">Alerts are evaluated locally on every tick and fire a native desktop notification.</div>
      </form>
      <div className="dock-table">
        <div className="dock-table-head"><span>SYMBOL</span><span>DIRECTION</span><span>PRICE</span><span>STATUS</span><span>CREATED</span><span /></div>
        <div className="dock-table-scroll">
          {alerts.length ? alerts.map((a) => (
            <div className="dock-table-row" key={a.id}>
              <span>{a.symbol}</span><span className={a.direction === 'above' ? 'up' : 'down'}>{a.direction.toUpperCase()}</span>
              <span>{fmtPrice(a.price)}</span><span className={a.active ? 'up' : 'muted'}>{a.triggeredAt ? 'TRIGGERED' : a.active ? 'ARMED' : 'OFF'}</span>
              <span>{fmtDateTime(a.createdAt / 1000)}</span>
              <button onClick={() => removeAlert(a.id)}><Trash2 size={12} /></button>
            </div>
          )) : <div className="dock-empty">No alerts armed.</div>}
        </div>
      </div>
    </div>
  )
}

function ScriptsTab() {
  const script = useStore((s) => s.script)
  const setScript = useStore((s) => s.setScript)
  const indicators = useStore((s) => s.indicators)
  const addIndicator = useStore((s) => s.addIndicator)
  const toast = useStore((s) => s.toast)
  const [valid, setValid] = useState(true)

  const apply = () => {
    try { new Function('bars', 'i', 'C', 'O', 'H', 'L', 'S', 'E', 'R', `"use strict"; return (${script});`) }
    catch (err) { setValid(false); toast(`Script error: ${err instanceof Error ? err.message : String(err)}`, 'error'); return }
    setValid(true)
    setScript(script)
    if (!indicators.some((i) => i.type === 'SCRIPT')) addIndicator('SCRIPT')
    toast('Script indicator applied', 'success')
  }

  return (
    <div className="dock-split">
      <div className="dock-form script-form">
        <div className="form-title">LOCAL SCRIPT INDICATOR <span className={valid ? 'up' : 'down'}>{valid ? '● VALID' : '● ERROR'}</span></div>
        <textarea spellCheck={false} value={script} onChange={(e) => { setScript(e.target.value); setValid(true) }} />
        <div className="form-hint">Available: C(offset) close · O · H · L · S(period) SMA · E(period) EMA · R(period) RSI. Example: (C() + S(20)) / 2</div>
        <button className="primary-btn" onClick={apply}>Apply to chart</button>
      </div>
      <div className="dock-table">
        <div className="dock-table-head"><span>INDICATOR</span><span>PERIOD</span><span>PANE</span><span>COLOR</span><span>ENABLED</span><span /></div>
        <div className="dock-table-scroll">
          {indicators.map((ind) => (
            <div className="dock-table-row" key={ind.id}>
              <span>{ind.type}{ind.type === 'SCRIPT' ? ' · custom' : ''}</span>
              <input type="number" min={2} value={ind.period} onChange={(e) => useStore.getState().updateIndicator(ind.id, { period: Number(e.target.value) })} />
              <span>{ind.pane === 0 ? 'PRICE' : `STUDY ${ind.pane}`}</span>
              <input type="color" value={ind.color} onChange={(e) => useStore.getState().updateIndicator(ind.id, { color: e.target.value })} />
              <button className={ind.enabled ? 'up' : 'muted'} onClick={() => useStore.getState().toggleIndicator(ind.id)}>{ind.enabled ? 'ON' : 'OFF'}</button>
              <button onClick={() => useStore.getState().removeIndicator(ind.id)}><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function IndicatorsTab() {
  const addIndicator = useStore((s) => s.addIndicator)
  const indicators = useStore((s) => s.indicators)
  return (
    <div className="indicator-picker">
      <div className="form-title">ADD STUDY</div>
      <div className="indicator-grid">
        {INDICATOR_TYPES.map((type: IndicatorType) => (
          <button key={type} onClick={() => addIndicator(type)}>
            <b>{type}</b><small>{indicators.filter((i) => i.type === type).length} active</small>
          </button>
        ))}
      </div>
      <div className="form-hint">Overlays sit on the price pane; oscillators get their own pane. The price pane is automatically kept dominant.</div>
    </div>
  )
}
