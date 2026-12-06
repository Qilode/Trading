import { useEffect, useState } from 'react'
import { Download, Upload, X } from 'lucide-react'
import { useStore } from '../store'

const ACCENTS = ['#22d3ee', '#a78bfa', '#34d399', '#f472b6', '#fbbf24', '#60a5fa']

export function SettingsModal() {
  const open = useStore((s) => s.settingsOpen)
  const setSettings = useStore((s) => s.setSettings)
  const setSyntrix = useStore((s) => s.setSyntrix)
  const accent = useStore((s) => s.accent)
  const setAccent = useStore((s) => s.setAccent)
  const precision = useStore((s) => s.precision)
  const setPrecision = useStore((s) => s.setPrecision)
  const panels = useStore((s) => s.panels)
  const togglePanel = useStore((s) => s.togglePanel)
  const exportWorkspace = useStore((s) => s.exportWorkspace)
  const importWorkspace = useStore((s) => s.importWorkspace)
  type OandaState = Awaited<ReturnType<typeof window.axiom.oandaStatus>>
  const [oanda, setOanda] = useState<OandaState | null>(null)
  const [accountId, setAccountId] = useState('')
  const [token, setToken] = useState('')
  const [oandaMessage, setOandaMessage] = useState('')

  useEffect(() => {
    if (open) void window.axiom.oandaStatus().then(setOanda).catch(() => setOanda(null))
  }, [open])

  const connectOanda = async () => {
    try {
      const status = await window.axiom.oandaConfigure(accountId, token)
      setOanda(status)
      setToken('')
      setOandaMessage(`Connected to practice account ${status.accountId}`)
      const s = useStore.getState()
      if (s.venue === 'oanda') void s.selectInstrument(s.instrument)
    } catch (err) {
      setOandaMessage(err instanceof Error ? err.message : String(err))
    }
  }

  const clearOanda = async () => {
    const status = await window.axiom.oandaClear()
    setOanda(status)
    setOandaMessage('Stored OANDA credentials removed.')
    setAccountId('')
  }

  if (!open) return null

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setSettings(false) }}>
      <div className="settings-modal">
        <div className="settings-head"><h2>Settings</h2><button onClick={() => setSettings(false)}><X size={18} /></button></div>
        <div className="settings-body">
          <section>
            <h3>APPEARANCE</h3>
            <label>Accent colour</label>
            <div className="accent-row">
              {ACCENTS.map((c) => <button key={c} className={accent === c ? 'active' : ''} style={{ background: c }} onClick={() => setAccent(c)} />)}
            </div>
            <label>Price precision</label>
            <select value={precision} onChange={(e) => setPrecision(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5, 6, 8].map((p) => <option key={p} value={p}>{p} decimals</option>)}
            </select>
          </section>

          <section>
            <h3>WORKSPACE PANELS</h3>
            <div className="settings-toggles">
              {Object.keys(panels).map((p) => (
                <label key={p}><input type="checkbox" checked={Boolean(panels[p])} onChange={() => togglePanel(p)} /> {p}</label>
              ))}
            </div>
          </section>

          <section>
            <h3>DATA SOURCES</h3>
            <div className="source-table">
              <div><b>Coinbase Exchange</b><span>Crypto spot · live WebSocket · candles, L2 depth, tape</span></div>
              <div><b>Kraken</b><span>Crypto spot · REST polling · candles, depth, tape</span></div>
              <div><b>Yahoo Finance</b><span>Stocks, ETFs, indices, forex, futures, metals (GC=F, SI=F) · delayed OHLC</span></div>
              <div><b>Spot Metals</b><span>XAU/USD and XAG/USD from public Swissquote quotes · session-derived candles</span></div>
              <div><b>OANDA Practice</b><span>Optional local API key · XAU_USD, indices, forex · 5s to monthly · practice only</span></div>
              <div><b>Nasdaq / OKX Options</b><span>US equity option chains · crypto options with IV and Greeks · delayed, analysis only</span></div>
              <div><b>SyntX / Weltrade MT5</b><span>41 synthetic indices via local MT5 · read-only quotes and history · Windows bridge</span></div>
              <div><b>Local CSV / JSON</b><span>Your own historical data, imported on this machine</span></div>
            </div>
            <p className="settings-note">Venues without a public depth feed show an explicit “no depth feed” state. No synthetic prices are ever presented as live market data.</p>
            <button className="settings-link" onClick={() => setSyntrix(true)}>Open SyntX terminal <span aria-hidden>↗</span></button>
          </section>

          <section>
            <h3>OANDA PRACTICE DATA <span className="practice-badge">PRACTICE ONLY</span></h3>
            <p className="settings-note">Add a practice API token to stream XAU_USD, XAG_USD, indices and forex from OANDA v20. The token is validated with a read-only request, stored locally in this app’s user-data folder, and encrypted with the OS keychain where available. It is never shown again and never sent anywhere except api-fxpractice.oanda.com.</p>
            <div className="oanda-form">
              <input placeholder="Practice account ID" inputMode="numeric" value={accountId} onChange={(e) => setAccountId(e.target.value)} />
              <input type="password" placeholder="Personal access token" value={token} onChange={(e) => setToken(e.target.value)} />
              <button className="primary-btn" onClick={() => void connectOanda()}>Connect</button>
              <button onClick={() => void clearOanda()}>Remove</button>
            </div>
            {oanda?.configured && <div className="oanda-status">
              <b>Connected · {oanda.accountId}</b>
              <span>environment: practice · token storage: {oanda.encryptionAvailable ? 'OS-encrypted' : 'local file'}</span>
            </div>}
            {oandaMessage && <div className="oanda-message">{oandaMessage}</div>}
            <p className="settings-note">This terminal is market-data and analysis only. No order endpoint exists in the app; live trading accounts and execution are deliberately unsupported.</p>
          </section>

          <section>
            <h3>WORKSPACE BACKUP</h3>
            <div className="settings-actions">
              <button onClick={() => void exportWorkspace()}><Download size={14} /> Export JSON</button>
              <button onClick={() => void importWorkspace()}><Upload size={14} /> Import JSON</button>
            </div>
            <p className="settings-note">Workspace, watchlist, alerts, journal and drawings stay in this app’s local storage. Nothing is uploaded.</p>
          </section>

          <section>
            <h3>SHORTCUTS</h3>
            <div className="shortcuts">
              <span><kbd>Ctrl</kbd>+<kbd>K</kbd> command palette</span>
              <span><kbd>Ctrl</kbd>+<kbd>S</kbd> export workspace</span>
              <span><kbd>Esc</kbd> close dialogs</span>
            </div>
          </section>

          <section>
            <h3>DISCLAIMER</h3>
            <p className="settings-note">AXIOM Terminal is a charting and analysis tool, not a broker. Market data comes from third parties and may be delayed or incomplete. Nothing here is financial advice.</p>
          </section>
        </div>
      </div>
    </div>
  )
}
