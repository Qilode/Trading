import { useMemo } from 'react'
import { useStore } from '../store'
import { bucketStart } from '../../../shared/timeframes'
import { computeFootprint, estimateTick } from '../lib/orderflow'
import { fmtCompact, fmtPrice } from '../lib/format'

export function FootprintPanel() {
  const trades = useStore((s) => s.trades)
  const candles = useStore((s) => s.candles)
  const timeframe = useStore((s) => s.timeframe)
  const precision = useStore((s) => s.precision)

  const last = candles.at(-1)
  const bucket = last ? bucketStart(last.time, timeframe) : 0
  const tick = useMemo(() => estimateTick(last?.close ?? 1), [last?.close])
  const rows = useMemo(() => {
    const current = trades.filter((t) => bucketStart(Math.floor(t.time), timeframe) === bucket)
    return computeFootprint(current, tick, 12)
  }, [trades, timeframe, bucket, tick])
  const max = Math.max(1e-12, ...rows.map((r) => r.total))
  const delta = rows.reduce((a, r) => a + r.delta, 0)

  return (
    <section className="panel fp-panel">
      <div className="panel-head">
        <span>FOOTPRINT · LIVE BAR</span>
        <span className={`panel-head-meta ${delta >= 0 ? 'up' : 'down'}`}>Δ {fmtCompact(delta)}</span>
      </div>
      <div className="fp-sub">tick {tick} · {rows.length} price levels · aggregated from exchange prints</div>
      <div className="fp-head"><span>PRICE</span><span>BUY</span><span>SELL</span><span>Δ</span></div>
      <div className="fp-rows">
        {rows.length ? rows.map((r) => (
          <div className="fp-row" key={r.price}>
            <div className="depth-bar" style={{ width: `${(r.total / max) * 100}%`, background: r.delta >= 0 ? 'rgba(38,208,164,.12)' : 'rgba(242,85,90,.12)' }} />
            <span>{fmtPrice(r.price, precision)}</span>
            <b className="up">{fmtCompact(r.buy)}</b>
            <b className="down">{fmtCompact(r.sell)}</b>
            <span className={r.delta >= 0 ? 'up' : 'down'}>{r.delta >= 0 ? '+' : ''}{fmtCompact(r.delta)}</span>
          </div>
        )) : <div className="panel-empty compact">Waiting for prints in the current bar…</div>}
      </div>
    </section>
  )
}
