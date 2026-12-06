import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Boxes, CheckCircle2, RefreshCw, Terminal, X } from 'lucide-react'
import type { SyntXSymbol, SyntXStatus } from '../../../shared/types'
import { SYNTX_FAMILY_MAP, SYNTX_FAMILIES, SYNTX_RISK_NOTE } from '../../../shared/syntrix'
import { useStore } from '../store'

function fmtPrice(value: number, digits: number) {
  if (!Number.isFinite(value)) return '—'
  return value.toLocaleString('en-US', {
    minimumFractionDigits: Math.min(Math.max(digits, 2), 6),
    maximumFractionDigits: Math.min(Math.max(digits, 2), 6),
  })
}

export function SyntrixModal() {
  const open = useStore((s) => s.syntrixOpen)
  const setSyntrix = useStore((s) => s.setSyntrix)
  const selectInstrument = useStore((s) => s.selectInstrument)
  const addWatchlist = useStore((s) => s.addWatchlist)
  const toast = useStore((s) => s.toast)

  const [status, setStatus] = useState<SyntXStatus | null>(null)
  const [symbols, setSymbols] = useState<SyntXSymbol[]>([])
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextStatus, nextSymbols] = await Promise.all([
        window.axiom.syntrixStatus(),
        window.axiom.syntrixSymbols(),
      ])
      setStatus(nextStatus)
      setSymbols(nextSymbols)
      if (!nextStatus.ok) setError(nextStatus.error ?? nextStatus.message)
    } catch (err) {
      setStatus(null)
      setSymbols([])
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return symbols.filter((symbol) => {
      if (filter !== 'all' && symbol.family !== filter) return false
      if (!q) return true
      return symbol.symbol.toLowerCase().includes(q)
        || symbol.description.toLowerCase().includes(q)
        || symbol.family.toLowerCase().includes(q)
    })
  }, [symbols, filter, query])

  const familyCount = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const symbol of symbols) counts[symbol.family] = (counts[symbol.family] ?? 0) + 1
    return counts
  }, [symbols])

  const openSymbol = async (symbol: SyntXSymbol) => {
    await selectInstrument({
      symbol: symbol.symbol,
      name: symbol.description || symbol.symbol,
      venue: 'syntrix',
      assetClass: 'index',
      exchange: 'Weltrade SyntX',
      precision: symbol.digits,
      tickSize: symbol.tickSize,
      family: symbol.family,
    })
    setSyntrix(false)
    toast(`Opened ${symbol.symbol}`, 'success')
  }

  const addSymbol = (symbol: SyntXSymbol) => {
    addWatchlist({
      symbol: symbol.symbol,
      name: symbol.description || symbol.symbol,
      venue: 'syntrix',
      assetClass: 'index',
      exchange: 'Weltrade SyntX',
      precision: symbol.digits,
      tickSize: symbol.tickSize,
      family: symbol.family,
    })
    toast(`${symbol.symbol} added to watchlist`, 'success')
  }

  if (!open) return null

  const ready = status?.ok
  const families = SYNTX_FAMILIES

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSyntrix(false) }}>
      <div className="syntrix-modal" role="dialog" aria-modal="true" aria-label="SyntX synthetic indices">
        <div className="syntrix-head">
          <div>
            <span className="eyebrow">WELTRADE SYNTHETICS · READ ONLY</span>
            <h2>SyntX Terminal</h2>
            <p>{symbols.length} synthetic indices, quoted and charted from the local MetaTrader 5 terminal.</p>
          </div>
          <div className="syntrix-head-actions">
            <button title="Refresh" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
            <button title="Close (Esc)" onClick={() => setSyntrix(false)}><X size={17} /></button>
          </div>
        </div>

        <div className="syntrix-body">
          <section className={`syntrix-status ${ready ? 'ready' : 'warning'}`}>
            <div className="syntrix-status-main">
              <span className={`syntrix-dot ${ready ? 'ok' : 'warn'}`} />
              <div>
                <b>{ready ? 'SyntX is live' : 'SyntX is not ready'}</b>
                <p>{status?.message ?? 'Checking the local MetaTrader 5 terminal…'}</p>
              </div>
            </div>
            <div className="syntrix-metrics">
              <div><span>MT5</span><b>{status?.terminal?.connected ? `Build ${status.terminal?.build ?? 0}` : 'Not connected'}</b></div>
              <div><span>Account</span><b>{status?.account?.server ?? 'No account'}</b></div>
              <div><span>SyntX symbols</span><b>{status?.syntCount ?? symbols.length ?? 0}</b></div>
              <div><span>Mode</span><b>Read-only</b></div>
            </div>
            {!ready && (
              <div className="syntrix-setup">
                <div className="syntrix-setup-head">
                  <AlertTriangle size={15} />
                  <b>Connect the read-only MT5 bridge</b>
                </div>
                <ol>
                  <li>Install Python 3.10+ if AXIOM could not find one.</li>
                  <li>Run <code>py -m pip install MetaTrader5</code> in the terminal you use for AXIOM.</li>
                  <li>Open MetaTrader 5, log in to a Weltrade account (demo is fine), and let it connect.</li>
                  <li>Confirm the SyntX symbols are visible in Market Watch, then return here and press refresh.</li>
                </ol>
                {error && <div className="syntrix-error">{error}</div>}
                <div className="syntrix-privacy">
                  <ShieldCheckIcon />
                  AXIOM never receives your MT5 login or password. It only reads quotes and history through the local terminal. There are no order, position or account-trade functions.
                </div>
              </div>
            )}
          </section>

          <div className="syntrix-grid">
            <aside className="syntrix-families">
              <div className="syntrix-section-head">
                <h3>INDEX FAMILIES</h3>
                <span>{families.length} types</span>
              </div>
              <div className="syntrix-family-list">
                {families.map((family) => {
                  const count = familyCount[family.family] ?? 0
                  return (
                    <button
                      key={family.id}
                      className={`syntrix-family ${filter === family.family ? 'active' : ''}`}
                      onClick={() => setFilter((current) => current === family.family ? 'all' : family.family)}
                    >
                      <div className="syntrix-family-top">
                        <b>{family.label}</b>
                        <span>{count || '—'}</span>
                      </div>
                      <small>{family.pattern}</small>
                      <em>{family.detail}</em>
                    </button>
                  )
                })}
              </div>
            </aside>

            <section className="syntrix-market">
              <div className="syntrix-section-head">
                <h3>LIVE SYMBOLS</h3>
                <span>{filtered.length} of {symbols.length}</span>
              </div>
              <div className="syntrix-toolbar">
                <div className="syntrix-filters">
                  <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
                  {families.map((family) => (
                    <button
                      key={family.id}
                      className={filter === family.family ? 'active' : ''}
                      onClick={() => setFilter(family.family)}
                    >
                      {family.label}
                    </button>
                  ))}
                </div>
                <input
                  placeholder="Filter symbols…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>

              <div className="syntrix-table">
                <div className="syntrix-table-head">
                  <span>SYMBOL</span>
                  <span>WHAT IT IS</span>
                  <span>LAST</span>
                  <span>CHANGE</span>
                  <span />
                </div>
                {loading && symbols.length === 0 && <div className="syntrix-empty"><Terminal size={18} /><p>Loading SyntX symbols from MT5…</p></div>}
                {!loading && symbols.length === 0 && (
                  <div className="syntrix-empty">
                    <Boxes size={20} />
                    <b>No SyntX symbols available</b>
                    <p>{ready ? 'The bridge returned an empty symbol list. Check that SyntX symbols are selected in MT5 Market Watch.' : 'Connect the bridge above to list synthetic indices.'}</p>
                    <button onClick={() => void load()}>Refresh</button>
                  </div>
                )}
                {filtered.map((symbol) => {
                  const family = SYNTX_FAMILY_MAP.get(symbol.family)
                  const up = symbol.changePct >= 0
                  return (
                    <div
                      key={symbol.symbol}
                      className="syntrix-row"
                      onClick={() => void openSymbol(symbol)}
                    >
                      <div className="syntrix-symbol-cell">
                        <b>{symbol.symbol}</b>
                        <small>{family?.label ?? symbol.family} · {symbol.digits} digits</small>
                      </div>
                      <div className="syntrix-desc-cell">{symbol.description}</div>
                      <div className="syntrix-price-cell">{fmtPrice(symbol.last, symbol.digits)}</div>
                      <div className={`syntrix-change-cell ${up ? 'up' : 'down'}`}>
                        {up ? '+' : ''}{symbol.changePct.toFixed(3)}%
                        <small>{up ? '+' : ''}{symbol.change.toFixed(symbol.digits)}</small>
                      </div>
                      <div className="syntrix-row-actions" onClick={(event) => event.stopPropagation()}>
                        <button onClick={() => void openSymbol(symbol)}>Open</button>
                        <button title="Add to watchlist" onClick={() => addSymbol(symbol)}>+</button>
                      </div>
                    </div>
                  )
                })}
              </div>
              {!loading && symbols.length > 0 && filtered.length === 0 && (
                <div className="syntrix-empty compact">No symbols match that filter.</div>
              )}
            </section>
          </div>

          <footer className="syntrix-foot">
            <div>
              <b>What you are trading</b>
              <p>{SYNTX_RISK_NOTE}</p>
            </div>
            <div className="syntrix-foot-meta">
              <span><CheckCircle2 size={13} /> Read-only bridge</span>
              <span><Terminal size={13} /> Local MT5 session</span>
              <span><Boxes size={13} /> {status?.syntCount ?? symbols.length} instruments</span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  )
}

function ShieldCheckIcon() {
  return (
    <span className="syntrix-shield" aria-hidden>
      <svg viewBox="0 0 20 20" width="15" height="15" fill="none">
        <path d="M10 2.2 16 4.7v5.1c0 4-2.5 7.2-6 8.2-3.5-1-6-4.2-6-8.2V4.7l6-2.5Z" stroke="currentColor" strokeWidth="1.4" />
        <path d="m7.2 10 2 2 3.6-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}