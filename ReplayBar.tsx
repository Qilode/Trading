import { Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react'
import { useStore } from '../store'
import { fmtDateTime } from '../lib/format'

export function ReplayBar() {
  const replay = useStore((s) => s.replay)
  const setReplay = useStore((s) => s.setReplay)
  const candles = useStore((s) => s.candles)

  if (!replay.active) return null
  const max = Math.max(1, candles.length)
  const current = candles[Math.min(replay.index, candles.length) - 1]

  return (
    <div className="replay-bar">
      <span className="replay-badge">REPLAY</span>
      <button title="Restart" onClick={() => setReplay({ index: 1 })}><RotateCcw size={14} /></button>
      <button title="Step back" onClick={() => setReplay({ index: Math.max(1, replay.index - 1) })}><SkipBack size={14} /></button>
      <button className="replay-play" title={replay.playing ? 'Pause' : 'Play'} onClick={() => setReplay({ playing: !replay.playing })}>
        {replay.playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <button title="Step forward" onClick={() => setReplay({ index: Math.min(max, replay.index + 1) })}><SkipForward size={14} /></button>
      <input type="range" min={1} max={max} value={Math.min(replay.index, max)} onChange={(e) => setReplay({ index: Number(e.target.value) })} />
      <span className="replay-count">{Math.min(replay.index, max)} / {max}</span>
      <select value={replay.speed} onChange={(e) => setReplay({ speed: Number(e.target.value) })}>
        {[0.5, 1, 2, 4, 8].map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
      <span className="replay-time">{current ? fmtDateTime(current.time) : '—'}</span>
      <button title="Exit replay" onClick={() => setReplay({ active: false, playing: false, index: candles.length })}><X size={14} /></button>
    </div>
  )
}
