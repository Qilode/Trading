/**
 * Read-only data verification. No credentials, no writes, no secrets.
 * Run: npm run verify:data
 */
const results = []
const check = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

const getJSON = async (url, headers = {}) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'AXIOMTerminal/verify', ...headers }, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function coinbase() {
  const rows = await getJSON('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=300&limit=10')
  if (!Array.isArray(rows) || rows.length < 5) throw new Error('no candles')
  // Coinbase returns [time, low, high, open, close, volume]
  const candles = rows.map((r) => ({ time: r[0], low: r[1], high: r[2], open: r[3], close: r[4], volume: r[5] }))
    .sort((a, b) => a.time - b.time).slice(-6)
  const spacing = candles.every((c, i) => i === 0 || c.time - candles[i - 1].time === 300)
  const ohlc = candles.every((c) => c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) && c.low > 0 && c.volume >= 0)
  check('Coinbase 5m candles: 300s spacing + valid OHLC', spacing && ohlc, `${candles.length} bars, last close ${candles.at(-1).close}`)

  const ticker = await getJSON('https://api.exchange.coinbase.com/products/BTC-USD/ticker')
  const price = Number(ticker.price)
  const drift = Math.abs(price - candles.at(-1).close) / price * 100
  check('Coinbase ticker agrees with recent candle close', Number.isFinite(price) && drift < 3, `ticker ${price.toFixed(2)} vs candle ${candles.at(-1).close.toFixed(2)} (${drift.toFixed(2)}%)`)

  const trades = await getJSON('https://api.exchange.coinbase.com/products/BTC-USD/trades?limit=5')
  check('Coinbase trade tape', Array.isArray(trades) && trades.length > 0 && ['buy', 'sell'].includes(trades[0].side), `${trades.length} prints`)

  const book = await getJSON('https://api.exchange.coinbase.com/products/BTC-USD/book?level=2')
  const sensible = book.bids?.[0] && book.asks?.[0] && Number(book.bids[0][0]) < Number(book.asks[0][0])
  check('Coinbase L2 depth (REST snapshot)', Boolean(sensible), `${book.bids?.length} bids / ${book.asks?.length} asks`)
}

async function kraken() {
  const json = await getJSON('https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=5')
  const key = Object.keys(json.result).find((k) => Array.isArray(json.result[k]))
  const rows = json.result[key]
  const valid = rows.length > 5 && rows.every((r) => Number(r[2]) >= Number(r[1]) && Number(r[3]) <= Number(r[1]))
  check('Kraken OHLC', valid, `${rows.length} bars, pair ${key}`)
}

async function yahoo() {
  const chart = await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=60d&interval=5m')
  const r = chart.chart.result?.[0]
  check('Yahoo AAPL 5m / 60d', Boolean(r?.timestamp?.length), `${r?.timestamp?.length ?? 0} bars`)

  const gold = await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=5d&interval=1h')
  check('Yahoo metals (GC=F gold futures)', Boolean(gold.chart.result?.[0]?.meta?.regularMarketPrice), `price ${gold.chart.result?.[0]?.meta?.regularMarketPrice}`)

  const index = await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=5d&interval=1h')
  check('Yahoo indices (^GSPC)', Boolean(index.chart.result?.[0]?.meta?.regularMarketPrice), `price ${index.chart.result?.[0]?.meta?.regularMarketPrice}`)

  const search = await getJSON('https://query1.finance.yahoo.com/v1/finance/search?q=EURUSD&quotesCount=5&newsCount=0')
  check('Yahoo cross-asset search', (search.quotes?.length ?? 0) > 0, `${search.quotes?.length ?? 0} quotes`)
}

async function metals() {
  const rows = await getJSON('https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD')
  const level = rows[0]?.spreadProfilePrices?.[0]
  const ok = level && Number(level.bid) > 0 && Number(level.ask) >= Number(level.bid)
  check('Spot XAU/USD bid/ask', Boolean(ok), ok ? `${level.bid} / ${level.ask}` : 'no quote')
}

async function options() {
  const nasdaq = await getJSON('https://api.nasdaq.com/api/quote/AAPL/option-chain?assetclass=stocks&limit=50', {
    'User-Agent': 'Mozilla/5.0', Accept: 'application/json',
  })
  const rows = nasdaq.data?.table?.rows ?? []
  check('Nasdaq AAPL option chain', rows.some((r) => Number(r.strike) > 0), `${rows.filter((r) => Number(r.strike) > 0).length} strikes`)

  const inst = await getJSON('https://www.okx.com/api/v5/public/instruments?instType=OPTION&uly=BTC-USD')
  const expiry = (inst.data ?? [])[0]?.instId?.split('-')[2] ?? ''
  const summary = await getJSON(`https://www.okx.com/api/v5/public/opt-summary?uly=BTC-USD&expTime=${expiry}`)
  check('OKX BTC options with Greeks', summary.code === '0' && (summary.data ?? []).length > 0,
    `${(summary.data ?? []).length} contracts, expiry ${expiry}`)
}

;(async () => {
  for (const [name, fn] of [['coinbase', coinbase], ['kraken', kraken], ['yahoo', yahoo], ['metals', metals], ['options', options]]) {
    try { await fn() } catch (err) { check(name, false, err instanceof Error ? err.message : String(err)) }
  }
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} checks passed.`)
  process.exit(failed ? 1 : 0)
})()
