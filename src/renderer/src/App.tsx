import { useEffect } from 'react'
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react'
import { useStore } from './store'
import { TopBar } from './components/TopBar'
import { Watchlist } from './components/Watchlist'
import { ChartPanel } from './components/ChartPanel'
import { OrderBookPanel } from './components/OrderBookPanel'
import { TapePanel } from './components/TapePanel'
import { FootprintPanel } from './components/FootprintPanel'
import { ProfilePanel } from './components/ProfilePanel'
import { ReplayBar } from './components/ReplayBar'
import { BottomDock } from './components/BottomDock'
import { CommandPalette } from './components/CommandPalette'
import { SettingsModal } from './components/SettingsModal'
import { ToolsModal } from './components/ToolsModal'
import { OptionsTerminal } from './components/OptionsTerminal'
import { SyntrixModal } from './components/SyntrixModal'
import { StatusBar } from './components/StatusBar'

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div className={`toast ${t.kind}`} key={t.id}>
          {t.kind === 'success' ? <CheckCircle2 size={15} /> : t.kind === 'error' ? <CircleAlert size={15} /> : <Info size={15} />}
          <span>{t.text}</span>
          <button onClick={() => dismiss(t.id)}><X size={13} /></button>
        </div>
      ))}
    </div>
  )
}

export default function App() {
  const panels = useStore((s) => s.panels)
  const replay = useStore((s) => s.replay)
  const venue = useStore((s) => s.venue)
  const symbol = useStore((s) => s.symbol)

  useEffect(() => { void useStore.getState().init() }, [])

  useEffect(() => {
    if (!replay.active || !replay.playing) return
    const id = setInterval(() => {
      const s = useStore.getState()
      if (s.replay.index >= s.candles.length) { s.setReplay({ playing: false }); return }
      s.setReplay({ index: s.replay.index + 1 })
    }, 420 / replay.speed)
    return () => clearInterval(id)
  }, [replay.active, replay.playing, replay.speed])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const s = useStore.getState()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); s.setPalette(true) }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void s.exportWorkspace() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') { e.preventDefault(); s.setTools(true) }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); s.setOptions(true) }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'x') { e.preventDefault(); s.setSyntrix(true) }
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        const tools = ['trend', 'hline', 'vline', 'ray', 'arrow', 'fib', 'rect', 'measure', 'text'] as const
        s.setTool(tools[Number(e.key) - 1])
      }
      if (e.key === 'Escape') { s.setPalette(false); s.setSettings(false); s.setTools(false); s.setOptions(false); s.setSyntrix(false) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        {panels.watchlist && <Watchlist />}
        <main className="center-column">
          <div className="chart-region">
            <ChartPanel key={`${venue}:${symbol}`} />
            <ReplayBar />
          </div>
          <div className="flow-column">
            {panels.orderbook && <OrderBookPanel />}
            {panels.tape && <TapePanel />}
            {panels.footprint && <FootprintPanel />}
            {panels.profile && <ProfilePanel />}
          </div>
        </main>
        <BottomDock />
      </div>
      <StatusBar />
      <CommandPalette />
      <SettingsModal />
      <ToolsModal />
      <OptionsTerminal />
      <SyntrixModal />
      <Toasts />
    </div>
  )
}
