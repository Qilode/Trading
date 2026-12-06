import { Plus, X } from 'lucide-react'
import { useStore } from '../store'
import { fmtCompact, fmtPct, fmtPrice } from '../lib/format'

export function Watchlist() {
  const watchlist = useStore((s) => s.watchlist)
  const tickers = useStore((s) => s.tickers)
  const selected = useStore((s) => s.symbol)
  const selectedVenue = useStore((s) => s.venue)
  const precision = useStore((s) => s.precision)
  const selectInstrument = useStore((s) => s.selectInstrument)
  const removeWatchlist = useStore((s) => s.removeWatchlist)
  const setPalette = useStore((s) => s.setPalette)

  return (
    <aside className="panel watchlist">
      <div className="panel-head">
        <span>WATCHLIST</span>
        <span className="panel-head-meta">{watchlist.length}</span>
        <button title="Add instrument" onClick={() => setPalette(true, 'watchlist')}><Plus size={14} /></button>
      </div>
      <div className="watch-columns"><span>SYMBOL</span><span>LAST</span><span>CHG%</span></div>
      <div className="watch-scroll">
        {watchlist.map((inst) => {
          const t = tickers[`${inst.venue}:${inst.symbol}`]
          const active = inst.symbol === selected && inst.venue === selectedVenue
          const up = (t?.changePct ?? 0) >= 0
          return (
            <div key={`${inst.venue}:${inst.symbol}`} className={`watch-row ${active ? 'selected' : ''}`} onClick={() => void selectInstrument(inst)}>
              <div className="watch-sym">
                <b>{inst.symbol}</b>
                <small>{inst.assetClass} · {inst.venue}</small>
              </div>
              <div className={`watch-price ${up ? 'up' : 'down'}`}>{fmtPrice(t?.price, precision)}</div>
              <div className="watch-actions">
                <span className={up ? 'up' : 'down'}>{fmtPct(t?.changePct)}</span>
                <small>{fmtCompact(t?.volume)}</small>
                <button title="Remove" onClick={(e) => { e.stopPropagation(); removeWatchlist(inst.venue, inst.symbol) }}><X size={11} /></button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="panel-foot">
        <span className="dot-live" />
        {watchlist.some((i) => i.venue === 'syntrix') ? 'SyntX quotes via local MT5 · 2s polling · read-only' : 'Live quotes where the venue supports streaming'}
      </div>
    </aside>
  )
}
