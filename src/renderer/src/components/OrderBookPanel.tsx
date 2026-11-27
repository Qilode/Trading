import { useMemo } from 'react'
import { useStore } from '../store'
import { bookImbalance } from '../lib/orderflow'
import { fmtCompact, fmtPrice } from '../lib/format'

export function OrderBookPanel() {
  const book = useStore((s) => s.book)
  const tickers = useStore((s) => s.tickers)
  const venue = useStore((s) => s.venue)
  const symbol = useStore((s) => s.symbol)
  const precision = useStore((s) => s.precision)

  const imbalance = useMemo(() => bookImbalance(book), [book])
  const maxSize = useMemo(() => Math.max(
    1e-12,
    ...(book?.bids.map((l) => l.size) ?? []),
    ...(book?.asks.map((l) => l.size) ?? []),
  ), [book])
  const ticker = tickers[`${venue}:${symbol}`]
  const mid = ticker?.price ?? (book && book.bids.length && book.asks.length
    ? (book.bids[0].price + book.asks[0].price) / 2 : undefined)

  const row = (level: { price: number; size: number }, side: 'bid' | 'ask') => (
    <div className={`book-row ${side}`} key={`${side}-${level.price}`}>
      <div className="depth-bar" style={{ width: `${Math.min(100, (level.size / maxSize) * 100)}%` }} />
      <span>{fmtPrice(level.price, precision)}</span>
      <span>{fmtCompact(level.size)}</span>
    </div>
  )

  return (
    <section className="panel book-panel">
      <div className="panel-head">
        <span>ORDER BOOK · L2 SNAPSHOT</span>
        <span className="panel-head-meta">{book ? `${book.bids.length}/${book.asks.length}` : '—'}</span>
      </div>
      {book ? (
        <>
          <div className="imbalance">
            <div className="imb-label"><span className="up">BID {imbalance.toFixed(1)}%</span><span className="down">{Math.abs(imbalance).toFixed(1)}% ASK</span></div>
            <div className="imb-track"><div className="imb-fill" style={{ width: `${Math.abs(imbalance)}%`, marginLeft: imbalance >= 0 ? 0 : `${100 - Math.abs(imbalance)}%`, background: imbalance >= 0 ? 'var(--up)' : 'var(--down)' }} /></div>
          </div>
          <div className="book-head"><span>PRICE</span><span>SIZE</span></div>
          <div className="book-asks">{[...book.asks].reverse().map((l) => row(l, 'ask'))}</div>
          <div className="book-mid">
            <span className={imbalance >= 0 ? 'up' : 'down'}>{fmtPrice(mid, precision)}</span>
            <small>{imbalance >= 0 ? '▲' : '▼'} order flow</small>
          </div>
          <div className="book-bids">{book.bids.map((l) => row(l, 'bid'))}</div>
        </>
      ) : (
        <div className="panel-empty">
          <b>No depth feed</b>
          <span>This venue does not publish a public level-2 book. Order flow panels activate on Coinbase or Kraken.</span>
        </div>
      )}
    </section>
  )
}
