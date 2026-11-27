import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Practice-only by design. The live host is intentionally not used anywhere in this app.
export const OANDA_PRACTICE_BASE = 'https://api-fxpractice.oanda.com'
export const OANDA_STREAM_BASE = 'https://stream-fxpractice.oanda.com'
export const OANDA_ENVIRONMENT = 'practice'

interface StoredConfig {
  accountId: string
  token: string
  encrypted: boolean
  configuredAt: number
}

function configPath(): string {
  return join(app.getPath('userData'), 'oanda-practice.json')
}

export interface OandaStatus {
  configured: boolean
  accountId: string | null
  environment: 'practice'
  encryptionAvailable: boolean
  configuredAt: number | null
}

export function getOandaStatus(): OandaStatus {
  const available = safeStorage.isEncryptionAvailable()
  try {
    if (!existsSync(configPath())) return { configured: false, accountId: null, environment: 'practice', encryptionAvailable: available, configuredAt: null }
    const raw = JSON.parse(readFileSync(configPath(), 'utf8')) as StoredConfig
    return {
      configured: Boolean(raw.accountId && raw.token),
      accountId: raw.accountId ?? null,
      environment: 'practice',
      encryptionAvailable: available,
      configuredAt: raw.configuredAt ?? null,
    }
  } catch {
    return { configured: false, accountId: null, environment: 'practice', encryptionAvailable: available, configuredAt: null }
  }
}

/** Returns credentials only to main-process code; never exposed to the renderer. */
export function getOandaCredentials(): { accountId: string; token: string } | null {
  try {
    if (!existsSync(configPath())) return null
    const raw = JSON.parse(readFileSync(configPath(), 'utf8')) as StoredConfig
    if (!raw.accountId || !raw.token) return null
    const token = raw.encrypted && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(raw.token, 'base64'))
      : raw.token
    return { accountId: raw.accountId, token }
  } catch { return null }
}

export async function configureOanda(accountId: string, token: string): Promise<OandaStatus> {
  const id = accountId.trim()
  const secret = token.trim()
  if (!/^[0-9][0-9-]{3,31}$/.test(id)) throw new Error('Account ID must be a numeric OANDA practice ID (digits and hyphens are accepted).')
  if (secret.length < 20) throw new Error('That does not look like an OANDA personal access token.')

  // Read-only validation. No order or account-modification endpoint is ever called.
  const res = await fetch(`${OANDA_PRACTICE_BASE}/v3/accounts/${id}`, {
    headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('OANDA rejected that token. Use a practice API token from fxpractice.oanda.com.')
    throw new Error(`OANDA validation failed (HTTP ${res.status}).`)
  }
  const body = await res.json() as { account?: { environment?: string } }
  if (body.account?.environment && body.account.environment !== 'practice') {
    throw new Error('Only OANDA practice accounts are supported. The supplied account is not a practice account.')
  }

  const encrypted = safeStorage.isEncryptionAvailable()
  const stored: StoredConfig = {
    accountId: id,
    token: encrypted ? safeStorage.encryptString(secret).toString('base64') : secret,
    encrypted,
    configuredAt: Date.now(),
  }
  writeFileSync(configPath(), JSON.stringify(stored), { encoding: 'utf8', mode: 0o600 })
  return getOandaStatus()
}

export function clearOanda(): OandaStatus {
  try { if (existsSync(configPath())) unlinkSync(configPath()) } catch { /* ignore */ }
  return getOandaStatus()
}

export function oandaHeaders(): Record<string, string> {
  const creds = getOandaCredentials()
  if (!creds) throw new Error('OANDA practice credentials are not configured. Add them in Settings.')
  return {
    Authorization: `Bearer ${creds.token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }
}
