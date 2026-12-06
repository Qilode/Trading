import { useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, Search } from 'lucide-react'
import type { Instrument } from '../../../shared/types'
import { useStore } from '../store'

interface Command { id: string; label: string; hint: string; run: () => void }

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen)
  const mode = useStore((s) => s.paletteMode)
  const setPalette = useStore((s) => s.setPalette)
  const selectInstrument = useStore((s) => s.selectInstrument)
  const addWatchlist = useStore((s) => s.addWatchlist)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Instrument[]>([])
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) { setQuery(''); setIndex(0); setTimeout(() => inputRef.current?.focus(), 30) }
  }, [open])

  useEffect(() => {
    if (!open || !query.trim()) { setResults([]); return }
    let cancelled = false
    const t = setTimeout(() => {
      void window.axiom.search(query).then((r) => { if (!cancelled) { setResults(r); setIndex(0) } }).catch(() => setResults([]))
    }, 180)
    return () => { cancelled = true; clearTimeout(t) }
  }, [query, open])

  const commands = useMemo<Command[]>(() => {
    const s = useStore.getState()
    return [
      { id: 'replay', label: 'Start market replay', hint: 'Step through history bar by bar', run: () => s.setReplay({ active: true, playing: false, index: Math.max(1, Math.floor(s.candles.length / 2)) }) },
      { id: 'export', label: 'Export workspace', hint: 'Save layout, alerts and journal to JSON', run: () => void s.exportWorkspace() },
      { id: 'import', label: 'Import workspace', hint: 'Restore a saved workspace', run: () => void s.importWorkspace() },
      { id: 'settings', label: 'Open settings', hint: 'Appearance, panels and data sources', run: () => s.setSettings(true) },
      { id: 'tools', label: 'Open trading toolkit', hint: 'Risk, pivots, fib, scanner, tester, performance, export', run: () => s.setTools(true) },
      { id: 'options', label: 'Open options terminal', hint: 'US equity and crypto option chains, Greeks, payoff strategies', run: () => s.setOptions(true) },
      { id: 'syntrix', label: 'Open SyntX terminal', hint: 'Weltrade synthetic indices via local MT5 · read-only', run: () => s.setSyntrix(true) },
      { id: 'watchlist', label: 'Add focused symbol to watchlist', hint: 'Current instrument', run: () => s.addWatchlist(s.instrument) },
      ...(['candles', 'line', 'area', 'bars', 'hollow'] as const).map((c) => ({
        id: `chart-${c}`, label: `Chart type: ${c}`, hint: 'Switch price rendering', run: () => s.setChartType(c),
      })),
      ...['watchlist', 'orderbook', 'tape', 'footprint', 'profile', 'journal', 'alerts', 'scripts', 'indicators'].map((p) => ({
        id: `panel-${p}`, label: `Toggle ${p} panel`, hint: 'Workspace layout', run: () => s.togglePanel(p),
      })),
    ].filter((c) => c.label.toLowerCase().includes(query.toLowerCase()) || !query.trim())
  }, [query])

  if (!open) return null

  const chooseInstrument = (inst: Instrument) => {
    if (mode === 'watchlist') { addWatchlist(inst); setPalette(false); useStore.getState().toast(`${inst.symbol} added to watchlist`, 'success') }
    else { void selectInstrument(inst); setPalette(false) }
  }

  const items = [...results.slice(0, 10).map((r) => ({ kind: 'inst' as const, inst: r })), ...commands.slice(0, 8).map((c) => ({ kind: 'cmd' as const, cmd: c }))]
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setPalette(false); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) }
    if (e.key === 'Enter') {
      e.preventDefault()
      const item = items[index]
      if (!item) return
      if (item.kind === 'inst') chooseInstrument(item.inst)
      else { item.cmd.run(); setPalette(false) }
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setPalette(false) }}>
      <div className="palette" onKeyDown={onKey}>
        <div className="palette-input">
          <Search size={18} />
          <input ref={inputRef} placeholder={mode === 'watchlist' ? 'Search instruments to add…' : 'Search any market, indicator or command…'} value={query} onChange={(e) => setQuery(e.target.value)} />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-results">
          {items.length === 0 && <div className="palette-empty">No results. Try “EURUSD”, “ES=F”, “AAPL” or a command.</div>}
          {items.map((item, i) => (
            <button key={item.kind === 'inst' ? `${item.inst.venue}:${item.inst.symbol}` : item.cmd.id} className={`palette-item ${i === index ? 'active' : ''}`} onMouseEnter={() => setIndex(i)} onClick={() => {
              if (item.kind === 'inst') chooseInstrument(item.inst)
              else { item.cmd.run(); setPalette(false) }
            }}>
              {item.kind === 'inst' ? <>
                <span className="palette-kind">{item.inst.assetClass}</span>
                <b>{item.inst.symbol}</b>
                <span>{item.inst.name}</span>
                <small>{item.inst.venue}</small>
              </> : <>
                <span className="palette-kind cmd">CMD</span>
                <b>{item.cmd.label}</b>
                <span>{item.cmd.hint}</span>
              </>}
              {i === index && <CornerDownLeft size={13} />}
            </button>
          ))}
        </div>
        <div className="palette-foot">Stocks · ETFs · Forex · Indices · Futures · Commodities · Crypto — search spans every connected venue</div>
      </div>
    </div>
  )
}
