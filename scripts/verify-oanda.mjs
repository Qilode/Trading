/**
 * Read-only OANDA practice verification. Never prints the token.
 * Supply credentials locally (NOT in chat):
 *   OANDA_ACCOUNT_ID=1234567 OANDA_TOKEN=... node scripts/verify-oanda.mjs
 */
const ACCOUNT = process.env.OANDA_ACCOUNT_ID
const TOKEN = process.env.OANDA_TOKEN
const BASE = 'https://api-fxpractice.oanda.com'

if (process.env.OANDA_ENVIRONMENT === 'live' || process.env.ALLOW_LIVE_ACCOUNT === 'true') {
  console.error('Refusing to run against a live account. This tool is practice-only.')
  process.exit(1)
}

if (!ACCOUNT || !TOKEN) {
  console.log('OANDA verification skipped (set OANDA_ACCOUNT_ID and OANDA_TOKEN locally to run).')
  console.log('No token was read from chat, and no credential file is modified by this script.')
  process.exit(0)
}

const headers = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' }
const masked = ACCOUNT.length > 4 ? `****${ACCOUNT.slice(-4)}` : '****'
const get = async (path) => {
  const res = await fetch(`${BASE}${path}`, { headers, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

;(async () => {
  try {
    const account = await get(`/v3/accounts/${ACCOUNT}`)
    if (account.account?.environment !== 'practice') throw new Error('Account is not a practice account')
    console.log(`PASS  account environment: practice (${masked})`)

    const candles = await get('/v3/instruments/XAU_USD/candles?granularity=M5&count=5&priceMode=M')
    const rows = candles.candles ?? []
    const last = rows.at(-1)
    const nested = last?.mid ?? last?.bid ?? last?.ask
    const close = Number(last?.close ?? last?.closeBid ?? nested?.c)
    const high = Number(last?.high ?? last?.highBid ?? nested?.h)
    const valid = rows.length >= 3 && close > 0 && high >= close
    console.log(`PASS  XAU_USD M5 candles: ${rows.length} bars, last close ${close}`)
    if (!valid) throw new Error('XAU_USD candle validation failed')

    const pricing = await get(`/v3/accounts/${ACCOUNT}/pricing?instruments=XAU_USD,NAS100_USD`)
    const prices = pricing.prices ?? []
    console.log(`PASS  streaming-capable pricing endpoint: ${prices.length} instruments`)
    for (const p of prices) {
      const bid = Number(p.closeoutBid ?? p.bids?.[0]?.price)
      const ask = Number(p.closeoutAsk ?? p.asks?.[0]?.price)
      console.log(`      ${p.instrument}: ${bid.toFixed(2)} / ${ask.toFixed(2)}`)
    }
    console.log('\nAll OANDA practice checks passed.')
  } catch (err) {
    console.error(`FAIL  ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
})()

