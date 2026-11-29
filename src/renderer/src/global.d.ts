import type { Candle, CandleRequest, FeedEvent, Instrument, OptionChain, OptionExpiry, OptionsVenue, SubscribeRequest } from '../shared/types'

type OandaStatus = {
  configured: boolean
  accountId: string | null
  environment: 'practice'
  encryptionAvailable: boolean
  configuredAt: number | null
}

declare global {
  interface Window {
    axiom: {
      getCandles: (req: CandleRequest) => Promise<Candle[]>
      getInstruments: (venue: Instrument['venue']) => Promise<Instrument[]>
      search: (query: string) => Promise<Instrument[]>
      subscribe: (req: SubscribeRequest) => Promise<void>
      unsubscribe: () => Promise<void>
      oandaStatus: () => Promise<OandaStatus>
      oandaConfigure: (accountId: string, token: string) => Promise<OandaStatus>
      oandaClear: () => Promise<OandaStatus>
      oandaDiagnose: () => Promise<Record<string, unknown>>
      optionExpiries: (venue: OptionsVenue, underlying: string) => Promise<OptionExpiry[]>
      optionChain: (venue: OptionsVenue, underlying: string, expiry: string) => Promise<OptionChain>
      onFeed: (cb: (event: FeedEvent) => void) => () => void
      notify: (title: string, body: string) => Promise<void>
      exportWorkspace: (data: string) => Promise<string | null>
      importWorkspace: () => Promise<string | null>
      saveText: (name: string, content: string) => Promise<string | null>
      saveImage: (name: string, dataUrl: string) => Promise<string | null>
      openExternal: (url: string) => Promise<void>
      platform: 'win32' | 'darwin' | 'linux'
      version: string
    }
  }
}

export {}
