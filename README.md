# AXIOM Terminal

A private, local-first desktop market terminal: live charts, order flow, multi-asset watchlists, replay, alerts, journaling and local script indicators. No account, no subscription, no telemetry. All data stays on your machine.

Built with Electron + React + TypeScript + TradingView Lightweight Charts.

## What it does

| Area | Features |
| --- | --- |
| Charts | Candles, hollow candles, bars, line, area; 27 timeframes from **1 second to 1 month**; **26 indicators** (EMA/SMA/WMA/DEMA/TEMA/Hull, VWAP, BB, Donchian, Keltner, Supertrend, Ichimoku, PSAR, RSI, MACD, Stoch, StochRSI, CCI, ADX, Williams %R, Momentum, ROC, OBV, CMF, ATR, custom scripts); drawing tools: trendline, horizontal, vertical, ray, arrow, Fibonacci, rectangle, measure, text |
| Order flow | Live time & sales tape, cumulative volume delta, buy/sell share, footprint ladder by price level, L2 order book with imbalance meter, volume profile with POC and 68% value area |
| Workflow | Market replay with play/pause/step/speed, price alerts with native desktop notifications, trade journal with P&L, command palette (`Ctrl/Cmd+K`), workspace export/import |
| Toolkit (`Ctrl+T`) | Position-size & risk calculator, classic/Fibonacci pivot points, Fibonacci retracement calculator, watchlist scanner, EMA-crossover strategy tester, journal performance analytics, candle CSV and chart PNG export |
| Pine Scripts | Save and edit your own Pine-v5-style indicators locally, check them for errors, toggle them on/off the chart, and include them in workspace backup |
| SyntX (`Ctrl+Shift+X`) | 41 Weltrade synthetic indices through a read-only local MT5 bridge: live quotes, history, 13 index-family breakdown, symbol browser, watchlist and chart integration |
| Options (`Ctrl+O`) | US equity and crypto option chains, IV/Greeks, put-call ratios, max pain, IV skew, 8 strategy payoff templates and an options activity scanner |
| Markets | Crypto, stocks, ETFs, forex, indices, futures, commodities and spot metals (XAU/USD, XAG/USD), searched across every connected venue |
| Privacy | Credentials optionally encrypted with the OS keychain; no server component; no order endpoints anywhere in the app |

## Data sources

| Venue | Coverage | Notes |
| --- | --- | --- |
| Coinbase Exchange | Crypto spot | Free public REST + WebSocket. Tick-by-tick trades and quote stream. Coinbase now requires authentication for WebSocket `level2`, so depth is a real REST snapshot polled every 2s — labelled as such in the UI. |
| Kraken | Crypto spot | Free public REST polling for candles, depth and trades. |
| Yahoo Finance | Stocks, ETFs, indices (^GSPC, ^NDX, ^DJI, ^FTSE, ^GDAXI), futures (ES=F, GC=F, SI=F, HG=F), forex | Delayed OHLC snapshots, polled every 15s. No trade prints or order book — the UI says so instead of inventing data. Range limits are respected (e.g. 5m ≤ 60 days). |
| Spot Metals | XAU/USD, XAG/USD | Public Swissquote bid/ask quotes every 2s. 1m candles are **derived from the live session** — history begins when the app starts. OANDA practice provides full history if configured. |
| OANDA Practice | XAU_USD, XAG_USD, indices, forex | Optional. Requires your own practice API key entered in Settings. Practice base URL only. |
| Local CSV / JSON | Your own data | Provider interface is pluggable in `src/main/providers.ts`. |

### Timeframes

The full ladder is `1s 2s 5s 10s 15s 30s 1m 2m 3m 4m 5m 10m 15m 20m 30m 1h 2h 3h 4h 6h 8h 12h 1d 2d 3d 1w 1M`.

A single registry (`src/shared/timeframes.ts`) drives the API, subscriptions, derivation and the dropdown. Only intervals a venue can actually supply are offered:

- Coinbase/Kraken sub-minute bars are aggregated from exchange prints (recent history only) and marked as derived.
- OANDA directly serves S5/S10/S15/S30 and M1/M2/M4/M5/M10/M15/M30 through H12/D/W/M.
- Other derived bars use the largest native interval that divides the target (e.g. 20m from 5m × 4), not a fixed chain from 1m.
- Monthly bars derived from daily data are approximate and flagged as such.

## OANDA practice key (optional)

1. Create a **practice** API token at [fxpractice.oanda.com](https://fxpractice.oanda.com).
2. In AXIOM, open **Settings → OANDA PRACTICE DATA**, enter the practice account ID (digits and hyphens are both accepted) and token, and click **Connect**.
3. The token is validated with a read-only `GET /v3/accounts/{id}` request. It is stored in the app's user-data folder, encrypted with `safeStorage` (OS keychain) when available, and never returned to the UI.
4. Select any `oanda` instrument from the command palette to stream live mid prices from OANDA's pricing stream.

Only `https://api-fxpractice.oanda.com` and `https://stream-fxpractice.oanda.com` are used. Live accounts and all order/execution endpoints are intentionally unsupported. Never paste a token into chat or into a workspace file.

To verify a key locally without the app, set environment variables on your machine and run the read-only script — it never prints the token:

```bash
OANDA_ACCOUNT_ID=1234567 OANDA_TOKEN=... npm run verify:oanda
```

## Run from source

Requires Node 22+ and npm.

```bash
npm install
# If npm blocks install scripts, run these once:
node node_modules/electron/install.js
node node_modules/esbuild/install.js

npm run dev        # live reload
npm run build      # typecheck + production bundle into out/
npm run preview    # run the built app
```

## Installers

**Windows** — a per-user NSIS installer is built on this machine:

```bash
npm run dist:win
# output: dist/AXIOM-Terminal-1.0.0-win-x64.exe
```

Run the installer, then launch **AXIOM Terminal** from the Start Menu. It does not need administrator rights.

**macOS** — an Electron app for macOS must be built on macOS (DMG creation and code signing need Apple tooling). I attempted the build from Windows and electron-builder refused with: *“Build for macOS is supported only on macOS.”* No `.dmg` was produced here.

To get one, either:
- Run the included GitHub Actions workflow `.github/workflows/build-mac.yml` (push the repo to GitHub, run the workflow, download the `.dmg` artifact), or
- On a Mac, open this folder and run `bash scripts/build-mac.sh`. It installs dependencies, builds, and prints the DMG path. The universal build supports Apple Silicon and Intel.

First launch on macOS may require right-click → Open because the app is not notarized.

## Pine-style custom indicators

Open **Tools → Pine Scripts** (`Ctrl+T`) to write, save, check and chart your own indicators. Scripts are stored in local app storage and included in workspace export/import — nothing is uploaded.

The engine runs a **local Pine v5-style subset**, not TradingView's proprietary Pine runtime. Supported:

- `indicator(title, overlay=...)`, `plot(...)`, `hline(...)`
- Series: `close`, `open`, `high`, `low`, `volume`
- Functions: `ta.sma/ema/wma/rsi/atr/highest/lowest/crossover/crossunder/change/roc/stdev/vwap`, `math.*`, `color.*`, `input()`
- Plain assignments (`x = ta.ema(close, 21)`), `and`/`or`/`not`, `na`, and typed declarations (`float x = ...`)

Four working examples are preloaded: **EMA Trend**, **RSI Oscillator**, **Bollinger Bands** and **AQZ MTF Fib Engine**. Use **Check script** to see plot counts or syntax errors before adding a script to the chart. `overlay=false` scripts get their own chart pane. Loops, `if` blocks, `request.*`, `strategy.*`, alerts and exchange-calls are not supported by the plot-only engine.

The **AQZ MTF Fib Engine** example is a dedicated drawing port of the AQZ multi-timeframe Fibonacci script. It supports the constructs that example uses: `request.security` higher-timeframe aggregation, `line.new`/`label.new`/`box.new`, drawing arrays, `barstate.islast` rendering, and the top-right bias/status dashboard. Load **AQZ MTF Fib Engine** from the example list, press **Check script**, then **Add to chart**. It draws the 46 Fibonacci levels, the 0.500–0.625 entry box, in-zone BUY/SELL arrows and the dashboard. Alerts are not wired to AXIOM's alert dialog.

## Options terminal

Press `Ctrl+O` (or the `$` button) to open the Options Terminal:

- **US equities/ETFs** — Nasdaq delayed option chains (bid/ask, volume, open interest, strikes, expiries) selected by `fromdate`.
- **Crypto options** — OKX public chains with quote, mark IV and delta/gamma/theta/vega, plus open interest.
- **Chain view** — call/put ladder around spot, ATM highlight, put/call volume and OI ratios, max pain and an IV-skew sparkline.
- **Strategy builder** — long call/put, covered call, bull call spread, bear put spread, straddle, strangle and iron condor, with legs, net debit, breakevens, max profit/loss, R:R and an SVG payoff-at-expiry chart.
- **Scanner** — filter by volume and call/put, sort by activity with volume/OI ratio, IV and delta; click a contract to load it into the strategy builder.

Data is delayed and analysis-only. No order entry, exercise or execution exists in the app. Crypto premiums are BTC-quoted and payoff is normalized to price-relative units — treat the payoff numbers as indicative and confirm contract specs on the exchange.

## SyntX synthetic indices

Press `Ctrl+Shift+X` (or the `Boxes` button) to open the SyntX Terminal. It connects to the MetaTrader 5 terminal already running on the machine and reads the 41 Weltrade synthetic indices: live bid/ask/last, change, session open, symbol metadata and historical candles.

**Setup (Windows)**
1. Install Python 3.10+ if AXIOM cannot find one.
2. `py -m pip install MetaTrader5`
3. Open MetaTrader 5 and log in to a Weltrade account (demo is fine). SyntX is MT5-only.
4. Leave MT5 running and connected. Return to AXIOM and press refresh in the SyntX Terminal.

AXIOM never receives your MT5 login or password. It attaches to the local terminal you are already using, reads quotes/history only, and has no order, position or account-trade functions. If MT5 is not running, or the Python package is missing, the modal shows the exact fix instead of fake prices.

Run `npm run verify:syntrix` to check MT5, the symbol list, a live quote and 120 one-minute candles. This is a real feed, not a simulation: prices come from the broker’s synthetic index engine.

SyntX uses the MT5-native timeframe set: `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`, `1w`, `1M`. Intervals MT5 does not serve (for example `10m` or `2m`) are intentionally not offered; the chart auto-fits the available history on every timeframe/symbol switch.

## Verification

```bash
npm run verify:data   # read-only checks of every free feed (10 checks)
npm run verify:syntrix # optional: local MT5 + MetaTrader5 package + SyntX symbols/quote/candles
npm run verify:oanda  # optional, read-only, never prints secrets
```

The data script asserts candle spacing and OHLC invariants, compares Coinbase's ticker to its last candle, and checks tape, depth, stocks, indices, metals and search.

## Known limits

- This is analysis software, not a broker. It cannot place, cancel or modify orders.
- Yahoo prices are delayed and have no order flow; sub-minute Coinbase/Kraken history is limited to recent prints.
- Spot-metal history without OANDA begins at app start.
- Third-party feeds can be incomplete or wrong. Verify important levels against the venue's own platform.
- Nothing here is financial advice.

## Layout

```
src/shared/        types + single timeframe registry
src/main/          Electron main, IPC, feed adapters, OANDA credential storage
src/preload/       contextBridge API (no raw Node access in renderer)
src/renderer/      React UI, store, chart engine, indicators, order-flow maths
scripts/           data verification, OANDA verification, icon generation, screenshot helper
```
