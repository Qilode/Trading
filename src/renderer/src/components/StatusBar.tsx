import { LockKeyhole, Wifi } from 'lucide-react'
import { useStore } from '../store'

export function StatusBar() {
  const status = useStore((s) => s.status)
  const error = useStore((s) => s.error)
  const watchlist = useStore((s) => s.watchlist)
  const tickers = useStore((s) => s.tickers)
  const candles = useStore((s) => s.candles)
  const venue = useStore((s) => s.venue)

  return (
    <footer className="statusbar">
      <span className={`status-dot ${status.state}`} />
      <span className="status-msg">{error ?? status.message}</span>
      <span className="status-sep" />
      <span>VENUE <b>{venue.toUpperCase()}</b></span>
      <span className="status-sep" />
      <span>BARS <b>{candles.length}</b></span>
      <span className="status-sep" />
      <span>QUOTES <b>{Object.keys(tickers).length}</b></span>
      <span className="status-sep" />
      <span>WATCH <b>{watchlist.length}</b></span>
      <div className="status-spacer" />
      <span className="status-private"><LockKeyhole size={11} /> LOCAL · PRIVATE</span>
      <span className="status-sep" />
      <span><Wifi size={11} /> NO ACCOUNT · NO API KEY</span>
      <span className="status-sep" />
      <span>v{window.axiom.version}</span>
    </footer>
  )
}
