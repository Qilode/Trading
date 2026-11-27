import { useMemo } from 'react'
import { useStore } from '../store'
import { computeCVD } from '../lib/orderflow'
import { fmtCompact, fmtClock, fmtPrice } from '../lib/format'

export function TapePanel() {
  const trades = useStore((s) => s.trades)
  const precision = useStore((s) => s.precision)
  const venue = useStore((s) => s.venue)
  const cvd = useMemo(() => computeCVD(trades), [trades])
  const net = cvd.at(-1)?.value ?? 0
  const buyShare = useMemo(() => {
    const buy = trades.filter((t) => t.side === 'buy').reduce((a, t) => a + t.size, 0)
    const total = trades.reduce((a, t) => a + t.size, 0)
    return total ? (buy / total) * 100 : 50
  }, [trades])

  return (
    <section className="panel tape-panel">
      <div className="panel-head">
        <span>TIME &amp; SALES</span>
        <span className="panel-head-meta">{trades.length} prints</span>
      </div>
      <div className="cvd-strip">
        <div className="cvd-label"><span className="up">BUY {buyShare.toFixed(0)}%</span><span className="down">{net >= 0 ? '+' : ''}{fmtCompact(net)} Δ</span></div>
        <div className="cvd-track"><div style={{ width: `${buyShare}%` }} /></div>
      </div>
      <div className="tape-head"><span>TIME</span><span>PRICE</span><span>SIZE</span></div>
      <div className="tape-scroll">
        {trades.length ? trades.map((t, i) => (
          <div className={`tape-row ${t.side}`} key={`${t.id}-${i}`}>
            <span>{fmtClock(t.time)}</span>
            <b>{fmtPrice(t.price, precision)}</b>
            <span>{fmtCompact(t.size)}</span>
          </div>
        )) : (
          <div className="panel-empty">
            <b>No trade stream</b>
            <span>{venue === 'yahoo' ? 'Yahoo Finance supplies OHLC snapshots only — no individual prints.' : 'Waiting for prints…'}</span>
          </div>
        )}
      </div>
    </section>
  )
}
