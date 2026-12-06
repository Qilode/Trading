import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { marketHub } from './market-hub'
import { clearOanda, configureOanda, getOandaStatus, oandaHeaders, OANDA_PRACTICE_BASE } from './oanda'
import { getOptionChain, getOptionExpiries } from './options'
import { stopSyntrixBridge, syntrixCandles, syntrixQuote, syntrixStatus, syntrixSymbols } from './syntrix'

const __dirname = join(fileURLToPath(new URL('.', import.meta.url)), '..')

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 700,
    title: 'AXIOM Terminal',
    backgroundColor: '#080b12',
    webPreferences: {
      preload: join(__dirname, 'preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  const offFeed = marketHub.on((event) => {
    if (!win.isDestroyed()) win.webContents.send('market:feed', event)
  })
  win.on('closed', offFeed)

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith('dev://')) {
      event.preventDefault()
      if (url.startsWith('http')) void shell.openExternal(url)
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, 'renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  marketHub.destroy()
  stopSyntrixBridge()
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('market:candles', (_e, req) => marketHub.getCandles(req))
ipcMain.handle('market:instruments', (_e, venue) => marketHub.getInstruments(venue))
ipcMain.handle('market:search', (_e, query) => marketHub.search(query))
ipcMain.handle('market:subscribe', (_e, req) => marketHub.subscribe(req))
ipcMain.handle('market:unsubscribe', () => marketHub.unsubscribe())

ipcMain.handle('oanda:status', () => getOandaStatus())
ipcMain.handle('oanda:configure', (_e, accountId: string, token: string) => configureOanda(accountId, token))
ipcMain.handle('oanda:clear', () => clearOanda())

// Read-only diagnostic: returns response shape only, never credentials.
ipcMain.handle('oanda:diagnose', async () => {
  try {
    const url = `${OANDA_PRACTICE_BASE}/v3/instruments/XAU_USD/candles?granularity=M5&count=3&priceMode=M`
    const res = await fetch(url, { headers: oandaHeaders(), signal: AbortSignal.timeout(15000) })
    const text = await res.text()
    let body: Record<string, unknown> = {}
    try { body = JSON.parse(text) as Record<string, unknown> } catch { /* not JSON */ }
    const rows = Array.isArray(body.candles) ? body.candles as Record<string, unknown>[] : []
    return {
      httpStatus: res.status,
      count: rows.length,
      keys: rows[0] ? Object.keys(rows[0]) : [],
      sample: rows[0] ? {
        time: rows[0].time, open: rows[0].open, close: rows[0].close,
        openBid: rows[0].openBid, closeBid: rows[0].closeBid,
      } : null,
      error: body.errorMessage ?? body.error ?? (res.ok ? null : text.slice(0, 200)),
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle('app:notify', (_e, title: string, body: string) => {
  if (Notification.isSupported()) new Notification({ title, body, silent: false }).show()
})

ipcMain.handle('app:openExternal', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
})

ipcMain.handle('options:expiries', (_e, venue, underlying) => getOptionExpiries(venue, underlying))
ipcMain.handle('options:chain', (_e, venue, underlying, expiry) => getOptionChain(venue, underlying, expiry))

ipcMain.handle('syntrix:status', () => syntrixStatus())
ipcMain.handle('syntrix:symbols', () => syntrixSymbols())
ipcMain.handle('syntrix:quote', (_e, symbol: string) => syntrixQuote(symbol))
ipcMain.handle('syntrix:candles', (_e, symbol: string, timeframe: string, limit: number) => syntrixCandles(symbol, timeframe, limit))

ipcMain.handle('file:saveText', async (_e, name: string, content: string) => {
  const result = await dialog.showSaveDialog({ title: 'Save file', defaultPath: name })
  if (result.canceled || !result.filePath) return null
  writeFileSync(result.filePath, content, 'utf8')
  return result.filePath
})

ipcMain.handle('file:saveImage', async (_e, name: string, dataUrl: string) => {
  const result = await dialog.showSaveDialog({ title: 'Save chart image', defaultPath: name, filters: [{ name: 'PNG', extensions: ['png'] }] })
  if (result.canceled || !result.filePath) return null
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  writeFileSync(result.filePath, Buffer.from(base64, 'base64'))
  return result.filePath
})

ipcMain.handle('workspace:export', async (_e, data: string) => {
  const result = await dialog.showSaveDialog({
    title: 'Export AXIOM workspace',
    defaultPath: 'axiom-workspace.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  writeFileSync(result.filePath, data, 'utf8')
  return result.filePath
})

ipcMain.handle('workspace:import', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Import AXIOM workspace',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePaths[0]) return null
  return readFileSync(result.filePaths[0], 'utf8')
})
