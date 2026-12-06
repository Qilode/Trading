import { useEffect, useState } from 'react'
import { Activity, Bell, BookOpen, Boxes, Code2, DollarSign, Download, PanelLeft, PanelRight, Search, Settings2, Upload, Wifi, Wrench } from 'lucide-react'
import { useStore } from '../store'
import { fmtClock, fmtPct, fmtPrice } from '../lib/format'

export function TopBar() {
  const instrument = useStore((s) => s.instrument)
  const tickers = useStore((s) => s.tickers)
  const status = useStore((s) => s.status)
  const precision = useStore((s) => s.precision)
  const panels = useStore((s) => s.panels)
  const togglePanel = useStore((s) => s.togglePanel)
  const setPalette = useStore((s) => s.setPalette)
  const setSettings = useStore((s) => s.setSettings)
  const setTools = useStore((s) => s.setTools)
  const setOptions = useStore((s) => s.setOptions)
  const setSyntrix = useStore((s) => s.setSyntrix)
  const exportWorkspace = useStore((s) => s.exportWorkspace)
  const importWorkspace = useStore((s) => s.importWorkspace)
  const [now, setNow] = useState(Date.now() / 1000)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(t)
  }, [])

  const ticker = tickers[`${instrument.venue}:${instrument.symbol}`]
  const price = ticker?.price
  const up = (ticker?.changePct ?? 0) >= 0

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">A</div>
        <div className="brand-text"><b>AXIOM</b><span>TERMINAL</span></div>
      </div>

      <button className="symbol-picker" onClick={() => setPalette(true)}>
        <span className="symbol-name">{instrument.symbol}</span>
        <span className="symbol-meta">{instrument.exchange} · {instrument.assetClass}</span>
        <Search size={15} />
      </button>

      <div className="top-quote">
        <span className={`top-price ${up ? 'up' : 'down'}`}>{fmtPrice(price, precision)}</span>
        <span className={`top-change ${up ? 'up' : 'down'}`}>{fmtPct(ticker?.changePct)}</span>
      </div>

      <div className="topbar-spacer" />

      <div className="panel-toggles">
        <button title="Toggle watchlist" className={panels.watchlist ? 'active' : ''} onClick={() => togglePanel('watchlist')}><PanelLeft size={15} /></button>
        <button title="Toggle order book" className={panels.orderbook ? 'active' : ''} onClick={() => togglePanel('orderbook')}><Activity size={15} /></button>
        <button title="Toggle time & sales" className={panels.tape ? 'active' : ''} onClick={() => togglePanel('tape')}><BookOpen size={15} /></button>
        <button title="Toggle scripts / indicators" className={panels.scripts ? 'active' : ''} onClick={() => togglePanel('scripts')}><Code2 size={15} /></button>
        <button title="Toggle alerts" className={panels.alerts ? 'active' : ''} onClick={() => togglePanel('alerts')}><Bell size={15} /></button>
        <button title="Toggle journal" className={panels.journal ? 'active' : ''} onClick={() => togglePanel('journal')}><PanelRight size={15} /></button>
      </div>

      <div className={`feed-chip ${status.state}`} title={status.message}>
        <Wifi size={13} />
        <span>{status.venue}</span>
        <i />
        <span>{status.state}</span>
      </div>

      <div className="top-actions">
        <button title="Import workspace" onClick={() => void importWorkspace()}><Upload size={15} /></button>
        <button title="Export workspace" onClick={() => void exportWorkspace()}><Download size={15} /></button>
        <button title="Trading toolkit (Ctrl+T)" onClick={() => setTools(true)}><Wrench size={15} /></button>
        <button title="Options terminal (Ctrl+O)" onClick={() => setOptions(true)}><DollarSign size={15} /></button>
        <button title="SyntX synthetic indices (Ctrl+Shift+X)" onClick={() => setSyntrix(true)}><Boxes size={15} /></button>
        <button title="Settings" onClick={() => setSettings(true)}><Settings2 size={15} /></button>
      </div>

      <div className="top-clock">{fmtClock(now)}</div>
    </header>
  )
}
