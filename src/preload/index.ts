import { contextBridge, ipcRenderer } from 'electron'
import type { Candle, CandleRequest, FeedEvent, Instrument, OptionChain, OptionExpiry, OptionsVenue, SubscribeRequest, SyntXStatus, SyntXSymbol, VenueId } from '../shared/types'

const api = {
  getCandles: (req: CandleRequest): Promise<Candle[]> => ipcRenderer.invoke('market:candles', req),
  getInstruments: (venue: VenueId): Promise<Instrument[]> => ipcRenderer.invoke('market:instruments', venue),
  search: (query: string): Promise<Instrument[]> => ipcRenderer.invoke('market:search', query),
  subscribe: (req: SubscribeRequest): Promise<void> => ipcRenderer.invoke('market:subscribe', req),
  unsubscribe: (): Promise<void> => ipcRenderer.invoke('market:unsubscribe'),
  oandaStatus: () => ipcRenderer.invoke('oanda:status') as Promise<{
    configured: boolean; accountId: string | null; environment: 'practice'; encryptionAvailable: boolean; configuredAt: number | null
  }>,
  oandaConfigure: (accountId: string, token: string) => ipcRenderer.invoke('oanda:configure', accountId, token) as Promise<{
    configured: boolean; accountId: string | null; environment: 'practice'; encryptionAvailable: boolean; configuredAt: number | null
  }>,
  oandaClear: () => ipcRenderer.invoke('oanda:clear') as Promise<{
    configured: boolean; accountId: string | null; environment: 'practice'; encryptionAvailable: boolean; configuredAt: number | null
  }>,
  oandaDiagnose: () => ipcRenderer.invoke('oanda:diagnose') as Promise<Record<string, unknown>>,
  optionExpiries: (venue: OptionsVenue, underlying: string): Promise<OptionExpiry[]> => ipcRenderer.invoke('options:expiries', venue, underlying),
  optionChain: (venue: OptionsVenue, underlying: string, expiry: string): Promise<OptionChain> => ipcRenderer.invoke('options:chain', venue, underlying, expiry),
  syntrixStatus: (): Promise<SyntXStatus> => ipcRenderer.invoke('syntrix:status'),
  syntrixSymbols: (): Promise<SyntXSymbol[]> => ipcRenderer.invoke('syntrix:symbols'),
  syntrixQuote: (symbol: string) => ipcRenderer.invoke('syntrix:quote', symbol),
  syntrixCandles: (symbol: string, timeframe: string, limit: number) => ipcRenderer.invoke('syntrix:candles', symbol, timeframe, limit),
  onFeed: (cb: (event: FeedEvent) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: FeedEvent) => cb(payload)
    ipcRenderer.on('market:feed', listener)
    return () => ipcRenderer.removeListener('market:feed', listener)
  },
  notify: (title: string, body: string): Promise<void> => ipcRenderer.invoke('app:notify', title, body),
  exportWorkspace: (data: string): Promise<string | null> => ipcRenderer.invoke('workspace:export', data),
  importWorkspace: (): Promise<string | null> => ipcRenderer.invoke('workspace:import'),
  saveText: (name: string, content: string): Promise<string | null> => ipcRenderer.invoke('file:saveText', name, content),
  saveImage: (name: string, dataUrl: string): Promise<string | null> => ipcRenderer.invoke('file:saveImage', name, dataUrl),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:openExternal', url),
  platform: process.platform as 'win32' | 'darwin' | 'linux',
  version: process.env.npm_package_version ?? '1.0.0',
}

contextBridge.exposeInMainWorld('axiom', api)
