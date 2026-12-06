import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AreaSeries, BarSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries,
  createChart, type IChartApi, type ISeriesApi, type UTCTimestamp,
} from 'lightweight-charts'
import type { Candle, Drawing, PineScript } from '../../../shared/types'
import { availableTimeframes, tfInfo } from '../../../shared/timeframes'
import { useStore } from '../store'
import { computeIndicators, type IndicatorLine } from '../lib/indicators'
import { runPine, type PineResult } from '../lib/pine'
import type { AqzDrawing } from '../lib/aqz'
import { fmtCompact, fmtPrice, uid } from '../lib/format'

type BarData = { time: UTCTimestamp; open: number; high: number; low: number; close: number; volume: number }

const toBar = (c: Candle): BarData => ({
  time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
})

export function ChartPanel() {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const priceRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | ISeriesApi<'Area'> | ISeriesApi<'Bar'> | null>(null)
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const indicatorSeries = useRef<Map<string, ISeriesApi<'Line'> | ISeriesApi<'Histogram'>>>(new Map())
  const dataKeyRef = useRef('')
  const lastBarRef = useRef('')
  const lastTimeRef = useRef(0)
  const [hover, setHover] = useState<Candle | null>(null)
  const [viewTick, setViewTick] = useState(0)
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null)

  const candles = useStore((s) => s.candles)
  const venue = useStore((s) => s.venue)
  const symbol = useStore((s) => s.symbol)
  const timeframe = useStore((s) => s.timeframe)
  const chartType = useStore((s) => s.chartType)
  const indicators = useStore((s) => s.indicators)
  const pineScripts = useStore((s) => s.pineScripts)
  const activePine = useStore((s) => s.activePine)
  const precision = useStore((s) => s.precision)
  const tool = useStore((s) => s.tool)
  const drawings = useStore((s) => s.drawings)
  const addDrawing = useStore((s) => s.addDrawing)
  const replay = useStore((s) => s.replay)
  const setTimeframe = useStore((s) => s.setTimeframe)

  const displayCandles = useMemo(
    () => replay.active ? candles.slice(0, Math.max(1, replay.index)) : candles,
    [candles, replay.active, replay.index],
  )

  const indicatorLines = useMemo(() => computeIndicators(displayCandles, indicators), [displayCandles, indicators])

  type ActivePine = { id: string; script: PineScript; result: PineResult }

  const pineResults = useMemo<ActivePine[]>(() => activePine.flatMap((id) => {
    const script = pineScripts.find((p) => p.id === id)
    if (!script) return []
    return [{ id, script, result: runPine(script.code, displayCandles, timeframe) }]
  }), [activePine, pineScripts, displayCandles, timeframe])

  const pineLines = useMemo<IndicatorLine[]>(() => {
    const studyPanes = new Set(indicatorLines.filter((l) => l.pane > 0).map((l) => l.pane)).size
    const lines: IndicatorLine[] = []
    pineResults.forEach(({ id, script, result }, idx) => {
      result.plots.forEach((plot, pi) => lines.push({
        key: `pine-${id}-${pi}`,
        label: `${script.name} · ${plot.title}`,
        pane: plot.overlay ? 0 : 1 + studyPanes + idx,
        kind: 'line',
        color: plot.color,
        data: plot.data,
      }))
    })
    return lines
  }, [pineResults, indicatorLines])

  const pineDrawings = useMemo<AqzDrawing[]>(() => pineResults.flatMap((r) => r.result.drawings ?? []), [pineResults])
  const aqxDashboard = useMemo(() => pineResults.find((r) => r.result.dashboard)?.result.dashboard, [pineResults])

  const allLines = useMemo(() => [...indicatorLines, ...pineLines], [indicatorLines, pineLines])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#0b0f18' },
        textColor: '#8b97ab',
        fontFamily: "'IBM Plex Mono', 'SF Mono', Consolas, monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: '#141b28' },
        horzLines: { color: '#141b28' },
      },
      rightPriceScale: { borderColor: '#1d2636', scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderColor: '#1d2636', timeVisible: true, secondsVisible: false, rightOffset: 6, barSpacing: 9 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#3c4a63', width: 1, style: 3, labelBackgroundColor: '#243049' },
        horzLine: { color: '#3c4a63', width: 1, style: 3, labelBackgroundColor: '#243049' },
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    })
    chartRef.current = chart

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      color: '#1d6f74',
      priceLineVisible: false,
      lastValueVisible: false,
    }, 0)
    volumeRef.current = volume
    try { chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } }) } catch { /* overlay scale */ }

    chart.subscribeCrosshairMove((param) => {
      if (!param || !param.time || !priceRef.current) { setHover(null); return }
      const data = param.seriesData.get(priceRef.current) as BarData | undefined
      if (data && 'open' in data) setHover({
        time: Number(data.time), open: data.open, high: data.high, low: data.low, close: data.close, volume: data.volume,
      })
    })
    chart.timeScale().subscribeVisibleTimeRangeChange(() => setViewTick((v) => v + 1))

    return () => {
      chart.remove()
      chartRef.current = null
      priceRef.current = null
      volumeRef.current = null
      indicatorSeries.current.clear()
    }
  }, [])

  /* Replace the price series when the chart style changes. */
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    if (priceRef.current) { try { chart.removeSeries(priceRef.current) } catch { /* already gone */ } }
    const common = {
      upColor: '#26d0a4', downColor: '#f2555a', borderVisible: false,
      wickUpColor: '#26d0a4', wickDownColor: '#f2555a',
      priceLineColor: '#22d3ee',
    }
    let series
    if (chartType === 'line') series = chart.addSeries(LineSeries, { color: '#22d3ee', lineWidth: 2, priceLineColor: '#22d3ee' }, 0)
    else if (chartType === 'area') series = chart.addSeries(AreaSeries, {
      lineColor: '#22d3ee', topColor: 'rgba(34,211,238,0.28)', bottomColor: 'rgba(34,211,238,0.01)', priceLineColor: '#22d3ee',
    }, 0)
    else if (chartType === 'bars') series = chart.addSeries(BarSeries, common, 0)
    else series = chart.addSeries(CandlestickSeries, {
      ...common,
      ...(chartType === 'hollow' ? { upColor: '#0b0f18', downColor: '#f2555a', borderVisible: true, borderUpColor: '#26d0a4', borderDownColor: '#f2555a' } : {}),
    }, 0)
    priceRef.current = series
    const bars = displayCandles.map(toBar)
    series.setData(bars)
    volumeRef.current?.setData(bars.map((b) => ({
      time: b.time, value: b.volume, color: b.close >= b.open ? 'rgba(38,208,164,0.30)' : 'rgba(242,85,90,0.30)',
    })))
    dataKeyRef.current = `${venue}:${symbol}:${timeframe}:${chartType}:${replay.active}:empty`
    lastBarRef.current = bars.length ? `${bars[bars.length - 1].time}:${bars[bars.length - 1].close}:${bars[bars.length - 1].volume}` : ''
    lastTimeRef.current = bars.length ? bars[bars.length - 1].time : 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType])

  /* Full reload when instrument / timeframe / replay mode changes. */
  useEffect(() => {
    const first = displayCandles[0]
    const dataSig = first ? `${first.time}:${first.close}` : 'empty'
    const key = `${venue}:${symbol}:${timeframe}:${chartType}:${replay.active}:${dataSig}`
    if (key === dataKeyRef.current) return
    const series = priceRef.current
    if (!series || !volumeRef.current) return
    const bars = displayCandles.map(toBar)
    series.setData(bars)
    volumeRef.current.setData(bars.map((b) => ({
      time: b.time, value: b.volume, color: b.close >= b.open ? 'rgba(38,208,164,0.30)' : 'rgba(242,85,90,0.30)',
    })))
    dataKeyRef.current = key
    lastBarRef.current = bars.length ? `${bars[bars.length - 1].time}:${bars[bars.length - 1].close}:${bars[bars.length - 1].volume}` : ''
    lastTimeRef.current = bars.length ? bars[bars.length - 1].time : 0
    const chart = chartRef.current
    const ts = chart?.timeScale()
    // A large timeframe change can leave the time scale on the previous bar spacing.
    // Reset auto-spacing, force the full data range, and fit once the series is applied.
    const fit = () => {
      if (!ts) return
      ;(ts as any).applyOptions({ barSpacing: undefined })
      if (bars.length > 1) ts.setVisibleRange({ from: bars[0].time, to: bars[bars.length - 1].time })
      ts.fitContent()
    }
    fit()
    const timer = setTimeout(fit, 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venue, symbol, timeframe, chartType, replay.active, displayCandles[0]?.time, displayCandles[0]?.close])

  /* Streaming updates: series.update() only, never setData on each tick. */
  useEffect(() => {
    const last = displayCandles.at(-1)
    const series = priceRef.current
    if (!last || !series || !volumeRef.current) return
    const sig = `${last.time}:${last.close}:${last.volume}`
    if (sig === lastBarRef.current || last.time < lastTimeRef.current) return
    const bar = toBar(last)
    series.update(bar)
    volumeRef.current.update({ time: bar.time, value: bar.volume, color: bar.close >= bar.open ? 'rgba(38,208,164,0.30)' : 'rgba(242,85,90,0.30)' })
    lastBarRef.current = sig
    lastTimeRef.current = last.time
  }, [displayCandles])

  /* Indicators, with pane stretch factors so price stays dominant. */
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const timer = setTimeout(() => {
      try {
        const wanted = new Set<string>()
        for (const line of allLines) {
          wanted.add(line.key)
          let series = indicatorSeries.current.get(line.key)
          if (!series) {
            while (chart.panes().length <= line.pane) chart.addPane()
            series = line.kind === 'histogram'
              ? chart.addSeries(HistogramSeries, { color: line.color, priceLineVisible: false, lastValueVisible: false }, line.pane)
              : chart.addSeries(LineSeries, { color: line.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true }, line.pane)
            indicatorSeries.current.set(line.key, series)
          }
          series.setData(line.data.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })))
        }
        for (const [key, series] of indicatorSeries.current) {
          if (!wanted.has(key)) { try { chart.removeSeries(series) } catch { /* ignore */ }; indicatorSeries.current.delete(key) }
        }
        const studyPanes = chart.panes().length - 1
        if (studyPanes > 0) {
          const priceWeight = Math.max(0.6, 1 - 0.12 * studyPanes)
          const studyWeight = (1 - priceWeight) / studyPanes
          chart.panes().forEach((pane, i) => {
            try { pane.setStretchFactor(i === 0 ? priceWeight : studyWeight) } catch { /* older engine */ }
          })
        } else {
          try { chart.panes()[0]?.setStretchFactor(1) } catch { /* ignore */ }
        }
      } catch { /* a bad indicator must not break the chart */ }
    }, 120)
    return () => clearTimeout(timer)
  }, [allLines])

  useEffect(() => {
    try { chartRef.current?.applyOptions({ localization: { priceFormatter: (p: number) => p.toFixed(precision) } }) } catch { /* ignore */ }
  }, [precision])

  /* Drawing overlay --------------------------------------------------- */
  const conversions = useRef<{ toTime: (x: number) => number; toPrice: (y: number) => number; toXY: (t: number, p: number) => { x: number; y: number } | null }>({
    toTime: () => 0, toPrice: () => 0, toXY: () => null,
  })

  useEffect(() => {
    conversions.current = {
      toTime: (x) => Number(chartRef.current?.timeScale().coordinateToTime(x) ?? 0),
      toPrice: (y) => Number(priceRef.current?.coordinateToPrice(y) ?? 0),
      toXY: (t, p) => {
        const chart = chartRef.current
        const s = priceRef.current
        if (!chart || !s) return null
        const x = chart.timeScale().timeToCoordinate(t as UTCTimestamp)
        const y = s.priceToCoordinate(p)
        if (x == null || y == null) return null
        return { x: Number(x), y: Number(y) }
      },
    }
  })

  const pointFromEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    return { x, y, time: conversions.current.toTime(x), price: conversions.current.toPrice(y) }
  }

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'cursor') return
    const p = pointFromEvent(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    setDraft({ x: p.x, y: p.y })
  }
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draft) return
    setDraft({ x: e.clientX - e.currentTarget.getBoundingClientRect().left, y: e.clientY - e.currentTarget.getBoundingClientRect().top })
  }
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draft) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    const time = conversions.current.toTime(x)
    const price = conversions.current.toPrice(y)
    const start = conversions.current.toTime(draft.x)
    const startPrice = conversions.current.toPrice(draft.y)
    if (time && price && start && startPrice) {
      const label = tool === 'text' ? (window.prompt('Drawing label', 'Note') ?? 'Note') : undefined
      const d: Drawing = {
        id: uid(), type: (tool === 'cursor' ? 'hline' : tool) as Drawing['type'],
        points: [{ time: start, price: startPrice }, { time, price }],
        color: '#f5a524', label,
      }
      addDrawing(d)
      useStore.getState().setTool('cursor')
    }
    setDraft(null)
  }

  const renderShape = (d: Drawing, color: string) => {
    void viewTick
    if (d.type === 'hline') {
      const a = conversions.current.toXY(d.points[0].time, d.points[0].price)
      if (!a) return null
      return <g key={d.id}><line x1={0} x2="100%" y1={a.y} y2={a.y} stroke={color} strokeWidth={1} strokeDasharray="4 3" /><text x={6} y={a.y - 5} fill={color} fontSize={10}>{fmtPrice(d.points[0].price, precision)}</text></g>
    }
    if (d.type === 'vline') {
      const a = conversions.current.toXY(d.points[0].time, d.points[0].price)
      if (!a) return null
      return <g key={d.id}><line x1={a.x} x2={a.x} y1={0} y2="100%" stroke={color} strokeWidth={1} strokeDasharray="4 3" /><text x={a.x + 4} y={14} fill={color} fontSize={9}>{new Date(d.points[0].time * 1000).toISOString().slice(5, 16).replace('T', ' ')}</text></g>
    }
    if (d.type === 'text') {
      const a = conversions.current.toXY(d.points[0].time, d.points[0].price)
      if (!a) return null
      return <g key={d.id}><circle cx={a.x} cy={a.y} r={2.5} fill={color} /><text x={a.x + 6} y={a.y - 6} fill={color} fontSize={11} fontWeight={600}>{d.label ?? 'Note'}</text></g>
    }
    if (d.points.length < 2) return null
    const a = conversions.current.toXY(d.points[0].time, d.points[0].price)
    const b = conversions.current.toXY(d.points[1].time, d.points[1].price)
    if (!a || !b) return null
    if (d.type === 'rect') {
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
      return <rect key={d.id} x={x} y={y} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={`${color}18`} stroke={color} strokeWidth={1} />
    }
    if (d.type === 'fib') {
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
      return <g key={d.id}>{levels.map((l) => {
        const y = a.y + (b.y - a.y) * l
        return <g key={l}><line x1={Math.min(a.x, b.x)} x2={Math.max(a.x, b.x) + 60} y1={y} y2={y} stroke={color} strokeOpacity={0.7} strokeWidth={1} /><text x={Math.max(a.x, b.x) + 4} y={y - 3} fill={color} fontSize={9}>{(l * 100).toFixed(1)}%</text></g>
      })}</g>
    }
    if (d.type === 'measure') {
      const delta = d.points[1].price - d.points[0].price
      const pct = d.points[0].price ? (delta / d.points[0].price) * 100 : 0
      const bars = Math.round((d.points[1].time - d.points[0].time) / tfInfo(timeframe).seconds)
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
      return <g key={d.id}>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1} strokeDasharray="5 3" />
        <circle cx={a.x} cy={a.y} r={3} fill={color} /><circle cx={b.x} cy={b.y} r={3} fill={color} />
        <rect x={mx - 62} y={my - 30} width={124} height={24} rx={3} fill="#0b1220" stroke={color} />
        <text x={mx} y={my - 14} fill={color} fontSize={10} textAnchor="middle">{`${delta >= 0 ? '+' : ''}${fmtPrice(delta, precision)} (${pct.toFixed(2)}%) · ${bars} bars`}</text>
      </g>
    }
    if (d.type === 'ray') {
      const dx = b.x - a.x, dy = b.y - a.y
      const endX = hostRef.current?.clientWidth ?? 1000
      const t = dx !== 0 ? (endX - a.x) / dx : 6
      return <g key={d.id}><line x1={a.x} y1={a.y} x2={a.x + dx * t} y2={a.y + dy * t} stroke={color} strokeWidth={1.5} /><circle cx={a.x} cy={a.y} r={3} fill={color} /></g>
    }
    if (d.type === 'arrow') {
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      const head = 9
      const p1 = `${b.x - head * Math.cos(angle - 0.5)},${b.y - head * Math.sin(angle - 0.5)}`
      const p2 = `${b.x - head * Math.cos(angle + 0.5)},${b.y - head * Math.sin(angle + 0.5)}`
      return <g key={d.id}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1.5} /><polygon points={`${b.x},${b.y} ${p1} ${p2}`} fill={color} /></g>
    }
    return <g key={d.id}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1.5} /><circle cx={a.x} cy={a.y} r={3} fill={color} /><circle cx={b.x} cy={b.y} r={3} fill={color} /></g>
  }

  const renderPineDrawingContent = (d: AqzDrawing) => {
    void viewTick
    const toPineXY = (t: number, p: number): { x: number; y: number } | null => {
      const chart = chartRef.current
      const price = priceRef.current
      if (!chart || !price) return null
      const rawX = chart.timeScale().timeToCoordinate(t as UTCTimestamp)
      const rawXNum = rawX == null ? NaN : Number(rawX)
      const x = Number.isFinite(rawXNum)
        ? rawXNum
        : (t > (lastTimeRef.current ?? 0) ? Number(chart.timeScale().width) : 0)
      const rawY = price.priceToCoordinate(p)
      const y = rawY == null ? NaN : Number(rawY)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null
      return { x, y }
    }
    if (d.kind === 'line') {
      const a = toPineXY(d.x1 ?? 0, d.y1 ?? 0)
      const b = toPineXY(d.x2 ?? d.x1 ?? 0, d.y2 ?? d.y1 ?? 0)
      if (!a || !b) return null
      return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={d.width ?? 1} />
    }
    if (d.kind === 'box') {
      const a = toPineXY(d.x1 ?? 0, d.y1 ?? 0)
      const b = toPineXY(d.x2 ?? d.x1 ?? 0, d.y2 ?? d.y1 ?? 0)
      if (!a || !b) return null
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
      return <rect x={x} y={y} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={d.fill ?? `${d.color}18`} stroke={d.color} strokeWidth={1} />
    }
    if (d.kind === 'label') {
      const a = toPineXY(d.time ?? 0, d.price ?? 0)
      if (!a) return null
      const anchor = d.anchor === 'right' ? 'end' : d.anchor === 'center' ? 'middle' : 'start'
      const size = d.size === 'tiny' ? 8 : 10
      return <text x={a.x} y={a.y} fill={d.textColor ?? '#fff'} fontSize={size} textAnchor={anchor} paintOrder="stroke" stroke="#0b0f18" strokeWidth={3}>{d.text}</text>
    }
    if (d.kind === 'arrow') {
      const a = toPineXY(d.time ?? 0, d.price ?? 0)
      if (!a) return null
      const up = d.direction !== 'down'
      const s = 5
      const points = up
        ? `${a.x},${a.y - s} ${a.x - s},${a.y + s} ${a.x + s},${a.y + s}`
        : `${a.x},${a.y + s} ${a.x - s},${a.y - s} ${a.x + s},${a.y - s}`
      return <g><polygon points={points} fill={d.color} /><text x={a.x + (up ? 8 : -8)} y={a.y + 3} fill={d.color} fontSize={9} textAnchor={up ? 'start' : 'end'}>{d.text}</text></g>
    }
    return null
  }

  const last = displayCandles.at(-1)
  const shown = hover ?? last
  const change = shown ? shown.close - shown.open : 0

  return (
    <section className="chart-panel">
      <div className="chart-toolbar">
        <select className="tf-select" value={timeframe} onChange={(e) => void setTimeframe(e.target.value)} title="Timeframe — from 1 second to 1 month">
          {availableTimeframes(venue).map((tf) => <option key={tf.code} value={tf.code}>{tf.label}</option>)}
        </select>
        <select className="chart-type-select" value={chartType} onChange={(e) => useStore.getState().setChartType(e.target.value as typeof chartType)}>
          <option value="candles">Candles</option><option value="hollow">Hollow</option><option value="bars">Bars</option>
          <option value="line">Line</option><option value="area">Area</option>
        </select>
        <div className="toolbar-spacer" />
        <div className="chart-tools">
          {(['cursor', 'trend', 'hline', 'vline', 'ray', 'arrow', 'fib', 'rect', 'measure', 'text'] as const).map((t) => (
            <button key={t} title={t} className={`tool-btn ${tool === t ? 'active' : ''}`} onClick={() => useStore.getState().setTool(t)}>
              {t === 'cursor' ? '↖' : t === 'trend' ? '╱' : t === 'hline' ? '—' : t === 'vline' ? '│' : t === 'ray' ? '➚' : t === 'arrow' ? '➤' : t === 'fib' ? '≡' : t === 'rect' ? '▭' : t === 'measure' ? '⤢' : 'T'}
            </button>
          ))}
          <button className="tool-btn" title="Clear drawings" onClick={() => useStore.getState().clearDrawings()}>⌫</button>
        </div>
        <button className={`replay-toggle ${replay.active ? 'active' : ''}`} onClick={() => {
          const s = useStore.getState()
          const next = !replay.active
          s.setReplay({ active: next, playing: false, index: next ? Math.max(1, Math.floor(candles.length / 2)) : candles.length })
        }}>⏵ REPLAY</button>
      </div>
      <div className="chart-legend">
        <span className="legend-symbol">{symbol}</span>
        <span className="legend-tf">{tfInfo(timeframe).label}</span>
        <span className={`legend-change ${change >= 0 ? 'up' : 'down'}`}>{change >= 0 ? '▲' : '▼'} {fmtPrice(shown?.close ?? 0, precision)}</span>
        {shown && <>
          <span>O <b>{fmtPrice(shown.open, precision)}</b></span>
          <span>H <b className="up">{fmtPrice(shown.high, precision)}</b></span>
          <span>L <b className="down">{fmtPrice(shown.low, precision)}</b></span>
          <span>C <b>{fmtPrice(shown.close, precision)}</b></span>
          <span>V <b>{fmtCompact(shown.volume)}</b></span>
        </>}
        <span className="legend-spacer" />
        {indicatorLines.filter((l) => l.key.endsWith('-u') || !l.key.includes('-')).slice(0, 6).map((l) => (
          <span key={l.key} style={{ color: l.color }}>{l.label}</span>
        ))}
      </div>
      <div className="chart-host" ref={hostRef}>
        <svg
          className={`draw-layer ${tool !== 'cursor' ? 'drawing' : ''}`}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        >
          {drawings.map((d) => renderShape(d, d.color))}
          {pineDrawings.map((d, i) => <g key={`pine-${i}`}>{renderPineDrawingContent(d)}</g>)}
          {draft && tool !== 'cursor' && (() => {
            const a = conversions.current.toXY(conversions.current.toTime(draft.x), conversions.current.toPrice(draft.y))
            return a ? <line x1={a.x} y1={a.y} x2={draft.x} y2={draft.y} stroke="#f5a524" strokeDasharray="4 3" /> : null
          })()}
        </svg>
                  {aqxDashboard && (
                    <div className="pine-dashboard">
                      <span>Bias Source ({aqxDashboard.biasSource})</span>
                      <b className={aqxDashboard.bias === 'BULLISH' ? 'up' : 'down'}>{aqxDashboard.bias}</b>
                      <span>Status</span>
                      <b className={aqxDashboard.aligned ? 'up' : 'down'}>{aqxDashboard.status}</b>
                    </div>
                  )}
                  {!candles.length && <div className="chart-empty">{useStore.getState().loading ? 'Loading market data…' : 'No data for this instrument'}</div>}
      </div>
    </section>
  )
}
