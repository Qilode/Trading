import { useMemo } from 'react'
import { useStore } from '../store'
import { computeVolumeProfile } from '../lib/orderflow'
import { fmtCompact, fmtPrice } from '../lib/format'

export function ProfilePanel() {
  const candles = useStore((s) => s.candles)
  const precision = useStore((s) => s.precision)
  const profile = useMemo(() => computeVolumeProfile(candles.slice(-240), 22), [candles])
  const last = candles.at(-1)?.close ?? 0

  return (
    <section className="panel profile-panel">
      <div className="panel-head">
        <span>VOLUME PROFILE</span>
        <span className="panel-head-meta">240 bars</span>
      </div>
      {profile ? (
        <>
          <div className="profile-stats">
            <span>POC <b>{fmtPrice(profile.poc, precision)}</b></span>
            <span>VAH <b>{fmtPrice(profile.vaHigh, precision)}</b></span>
            <span>VAL <b>{fmtPrice(profile.vaLow, precision)}</b></span>
          </div>
          <div className="profile-rows">
            {[...profile.rows].reverse().map((row, i) => {
              const inVA = row.high <= profile.vaHigh && row.low >= profile.vaLow
              const isPoc = Math.abs(row.mid - profile.poc) < (row.high - row.low) / 2
              const width = (row.volume / profile.maxVolume) * 100
              return (
                <div className={`profile-row ${inVA ? 'va' : ''} ${isPoc ? 'poc' : ''} ${last >= row.low && last <= row.high ? 'last' : ''}`} key={i}>
                  <span>{fmtPrice(row.mid, precision)}</span>
                  <div className="profile-bar"><div style={{ width: `${width}%` }} /></div>
                  <span>{fmtCompact(row.volume)}</span>
                </div>
              )
            })}
          </div>
        </>
      ) : <div className="panel-empty compact">Not enough candles for a profile.</div>}
    </section>
  )
}
