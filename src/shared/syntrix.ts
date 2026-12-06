export interface SyntXFamily {
  id: string
  label: string
  family: string
  volatility: string
  pattern: string
  detail: string
  bestFor: string
}

/** Documented SyntX index families. Symbol names/levels come from the MT5 terminal. */
export const SYNTX_FAMILIES: SyntXFamily[] = [
  {
    id: 'fx',
    label: 'FX Vol',
    family: 'fx',
    volatility: '20% – 99%',
    pattern: 'Continuous diffusion, no jumps',
    detail: 'FX index with fixed annualised volatility. The number is the target volatility; the path stays smooth and is independent of real news.',
    bestFor: 'Volatility studies, mean reversion and range systems without gap risk',
  },
  {
    id: 'sfx',
    label: 'SFX Vol',
    family: 'sfx',
    volatility: '20% – 99%',
    pattern: 'FX Vol plus spikes ~every 30 minutes',
    detail: 'Same fixed-volatility engine as FX Vol, with an occasional up or down spike. The spike interval is average, not exact.',
    bestFor: 'Gap and spike testing, breakout false-signal studies',
  },
  {
    id: 'pain',
    label: 'PainX',
    family: 'pain',
    volatility: 'Step growth',
    pattern: 'Only up; one drop every 400–1,200 ticks',
    detail: 'The index trends up and drops by one tick at intervals defined by the level. Designed for long-only scalps and pullback entries.',
    bestFor: 'Short-term long entries, pullback and time-based exits',
  },
  {
    id: 'gain',
    label: 'GainX',
    family: 'gain',
    volatility: 'Step growth',
    pattern: 'Only down; one jump every 400–1,200 ticks',
    detail: 'The mirror of PainX: the index trends down and jumps by one tick at the defined interval.',
    bestFor: 'Short-term short entries and fade studies',
  },
  {
    id: 'flip',
    label: 'FlipX',
    family: 'flip',
    volatility: '1x – 5x step',
    pattern: '50% chance of direction change each step',
    detail: 'A range instrument. Each step has a 50% chance of reversing direction; the level controls the fixed or random step multiplier.',
    bestFor: 'Range trading, mean reversion and exit-timing tests',
  },
  {
    id: 'switch',
    label: 'SwitchX',
    family: 'switch',
    volatility: 'Step growth',
    pattern: 'Down, jumps every 600–1,800 ticks, then reverses',
    detail: 'Starts as a decreasing index. At the defined interval it jumps and switches to the PainX-like up regime.',
    bestFor: 'Reversal and regime-switch studies',
  },
  {
    id: 'break',
    label: 'BreakX',
    family: 'break',
    volatility: 'Step growth',
    pattern: 'Down, jumps every 600–1,800 ticks; jump size decides the regime',
    detail: 'A decreasing index with periodic jumps. If a jump is larger than the previous one, behaviour switches to the PainX up regime; otherwise it keeps trending down.',
    bestFor: 'Jump-size and regime-break testing',
  },
  {
    id: 'trend',
    label: 'TrendX',
    family: 'trend',
    volatility: 'Step growth',
    pattern: 'Down with jumps; trend changes switch the regime',
    detail: 'A trend-following synthetic. Jumps form new trend structure, and a downtrend switch changes the behaviour toward PainX.',
    bestFor: 'Trend continuation and regime-change research',
  },
  {
    id: 'plus',
    label: 'PlusX 1',
    family: 'plus',
    volatility: 'Linear growth',
    pattern: 'Steps increase by 1 each time',
    detail: 'Linear progression index: each successive step is one larger than the previous. Reversal probability rises with step size.',
    bestFor: 'Accelerating-step and probability studies',
  },
  {
    id: 'fibo',
    label: 'FiboX',
    family: 'fibo',
    volatility: 'Fibonacci growth',
    pattern: 'Steps follow the Fibonacci sequence',
    detail: 'Step sizes follow the Fibonacci sequence, with reversal probability increasing as the index advances.',
    bestFor: 'Fibonacci and acceleration studies',
  },
  {
    id: 'quad',
    label: 'QuadX',
    family: 'quad',
    volatility: 'Quadratic growth',
    pattern: 'Steps follow n²',
    detail: 'Quadratic step growth: step sizes grow with the square of the step number. Reversal probability rises as the index advances.',
    bestFor: 'Explosive-step and tail-risk studies',
  },
  {
    id: 'max',
    label: 'MAX PainX',
    family: 'max',
    volatility: 'Growing jumps',
    pattern: 'Up with occasional opposite jumps; jump size/frequency grow',
    detail: 'Combines progression with PainX-style opposite jumps. Jump size and probability grow with each tick, resetting after a jump.',
    bestFor: 'Accelerating counter-jump and tail-risk work',
  },
  {
    id: 'maxgain',
    label: 'MAX GainX',
    family: 'maxgain',
    volatility: 'Growing jumps',
    pattern: 'Down with occasional opposite jumps; jump size/frequency grow',
    detail: 'The GainX counterpart: downward progression with growing, increasingly likely upward jumps.',
    bestFor: 'Accelerating counter-jump and tail-risk work',
  },
]

export const SYNTX_FAMILY_MAP = new Map(SYNTX_FAMILIES.map((family) => [family.id, family]))

export const SYNTX_RISK_NOTE =
  'SyntX instruments are synthetic indices generated by the broker’s random-number engine. They are not ownership of an underlying asset, do not track a real market, and can behave differently from the instruments they resemble. Past behaviour in a synthetic series is not evidence of future results.'