import { create } from 'zustand'
import { isAndroidVault, nativeVault, migrateVault, saveVault } from './apiVault.js'
import type { BillingAdapter } from './billingAdapter.js'
import { normalizePricing, type TokenPricing } from './tokenPricing.js'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type ProviderMode = 'deepseek' | 'openai' | 'anthropic'
export type ReasoningMode = 'none' | 'effort' | 'thinking' | 'budget' | 'adaptive'
export type SearchMode = 'none' | 'openai-web' | 'anthropic-web'
export type Provider = { mode: ProviderMode; baseUrl: string; model: string; reasoningMode?: ReasoningMode; searchMode?: SearchMode; deliveryMode?: 'stream' | 'buffered'; requestUsage?: boolean; mathFormatting?: boolean; prices?: Record<string, TokenPricing>; billingAdapter?: BillingAdapter }

export const reasoningModeFor = (provider: Provider): ReasoningMode =>
  provider.mode === 'openai' ? (provider.reasoningMode === 'none' || provider.reasoningMode === 'thinking' ? provider.reasoningMode : 'effort') :
  provider.mode === 'anthropic' ? (provider.reasoningMode === 'none' || provider.reasoningMode === 'adaptive' ? provider.reasoningMode : 'budget') : 'none'

export const searchModeFor = (provider: Provider): SearchMode =>
  provider.mode === 'openai' && provider.searchMode === 'openai-web' ? 'openai-web' :
  provider.mode === 'anthropic' && provider.searchMode === 'anthropic-web' ? 'anthropic-web' : 'none'
export const DEFAULT_PROVIDER: Provider = {
  mode: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash',
}

const normalizePrices = (value: unknown): Record<string, TokenPricing> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const entries: [string, TokenPricing][] = []
  for (const [model, price] of Object.entries(value).slice(0, 1000)) {
    const normalized = normalizePricing(price)
    if (model.trim() && model.length <= 256 && normalized) entries.push([model, normalized])
  }
  return Object.fromEntries(entries)
}

export const normalizeProvider = (provider: Provider): Provider => {
  const model = provider.model.trim()
  if (!model || model.length > 256) throw new Error('Model ID is required')
  if (provider.mode === 'deepseek') return { ...DEFAULT_PROVIDER, model, prices: normalizePrices(provider.prices) }
  if (provider.mode !== 'openai' && provider.mode !== 'anthropic') throw new Error('Unsupported API protocol')
  const url = new URL(provider.baseUrl.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS base URL without credentials, query or fragment')
  }
  const baseUrl = url.href.replace(/\/+$/, '').replace(/\/(chat\/completions|messages|models)$/, '')
  return { mode: provider.mode, baseUrl, model, reasoningMode: reasoningModeFor(provider), searchMode: searchModeFor(provider), deliveryMode: provider.deliveryMode === 'buffered' ? 'buffered' : 'stream', requestUsage: provider.mode === 'openai' && provider.requestUsage === true, mathFormatting: provider.mathFormatting !== false, prices: normalizePrices(provider.prices), billingAdapter: provider.billingAdapter === 'new-api' ? 'new-api' : provider.billingAdapter === 'openrouter' && url.origin === 'https://openrouter.ai' ? 'openrouter' : 'none' }
}

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** Android API profiles are stored in the native encrypted vault; other preferences remain local. */
export type ApiProfile = { id: string; name: string; provider: Provider; apiKey: string | null; modelIds: string[] }

type Settings = {
  credentialBusy: boolean
  vaultState: 'browser' | 'pending' | 'protected'
  profiles: ApiProfile[]
  activeProfileId: string
  apiKey: string | null
  provider: Provider
  modelIds: string[]
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
}

const KEYS = {
  apiKey: 'chat-demo:api-key',
  apiProfiles: 'chat-demo:api-profile-state-v1',
  provider: 'chat-demo:provider',
  modelIds: 'chat-demo:model-ids',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  siderCollapsed: 'chat-demo:sider-collapsed',
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return location
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

const validModelIds = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 256))].slice(0, 10000) : []

const initialApiState = () => {
  // One atomic record binds the active ID to its endpoint and credential.
  // Legacy single-provider values are used only before the first profile save.
  const profiles: ApiProfile[] = []
  try {
    const saved = JSON.parse(read(KEYS.apiProfiles) ?? 'null')
    if (Array.isArray(saved?.profiles)) for (const item of saved.profiles.slice(0, 100)) {
      if (!item || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' ||
          profiles.some(p => p.id === item.id)) continue
      try {
        profiles.push({ id: item.id, name: item.name.slice(0, 80), provider: normalizeProvider(item.provider),
          apiKey: typeof item.apiKey === 'string' ? item.apiKey : null, modelIds: validModelIds(item.modelIds) })
      } catch { /* ignore malformed profile */ }
    }
    if (profiles.length) {
      const active = profiles.find(p => p.id === saved.activeProfileId) ?? profiles[0]
      return { provider: active.provider, apiKey: active.apiKey, modelIds: active.modelIds, activeProfileId: active.id, profiles }
    }
  } catch { /* preserve existing single-provider configuration */ }
  let provider = DEFAULT_PROVIDER
  let modelIds: string[] = []
  try { provider = normalizeProvider(JSON.parse(read(KEYS.provider) ?? 'null') ?? DEFAULT_PROVIDER) } catch { /* legacy default */ }
  try { modelIds = validModelIds(JSON.parse(read(KEYS.modelIds) ?? '[]')) } catch { /* invalid cache */ }
  const apiKey = read(KEYS.apiKey)
  const active: ApiProfile = { id: 'legacy', name: 'Default API', provider, apiKey, modelIds }
  return { provider, apiKey, modelIds, activeProfileId: active.id, profiles: [active] }
}

export const useSettings = create<Settings>(() => ({
  ...initialApiState(),
  credentialBusy: false,
  vaultState: isAndroidVault() ? 'pending' : 'browser',
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
}))

// Reject malformed legacy records instead of silently dropping a credential during migration.
const parseVaultDocument = (document: string) => {
  const value = JSON.parse(document)
  if (!Array.isArray(value?.profiles) || value.profiles.length < 1 || value.profiles.length > 100 ||
      typeof value.activeProfileId !== 'string') throw new Error('VAULT_INVALID_DOCUMENT')
  const profiles: ApiProfile[] = []
  for (const item of value.profiles) {
    if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 256 ||
        typeof item.name !== 'string' || profiles.some(p => p.id === item.id) ||
        !(item.apiKey === null || typeof item.apiKey === 'string') || !Array.isArray(item.modelIds)) {
      throw new Error('VAULT_INVALID_DOCUMENT')
    }
    profiles.push({ id: item.id, name: item.name, provider: normalizeProvider(item.provider),
      apiKey: item.apiKey, modelIds: validModelIds(item.modelIds) })
  }
  const active = profiles.find(p => p.id === value.activeProfileId)
  if (!active) throw new Error('VAULT_INVALID_DOCUMENT')
  return { profiles, activeProfileId: active.id, provider: active.provider, apiKey: active.apiKey, modelIds: active.modelIds }
}
export const initializeApiVault = async () => {
  if (!isAndroidVault()) return
  const state = await migrateVault(nativeVault(), localStorage, () => {
    const raw = localStorage.getItem(KEYS.apiProfiles)
    if (raw !== null) {
      // Existing profile record is authoritative, including inactive profiles.
      parseVaultDocument(raw)
      return raw
    }
    const old = initialApiState()
    // A malformed legacy endpoint must not be silently paired with the default provider.
    const legacyProvider = localStorage.getItem(KEYS.provider)
    if (legacyProvider !== null) normalizeProvider(JSON.parse(legacyProvider))
    return JSON.stringify({ profiles: old.profiles, activeProfileId: old.activeProfileId })
  }, parseVaultDocument)
  useSettings.setState({ ...state, vaultState: 'protected', credentialBusy: false })
}

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setApiKey = (apiKey: string | null) => {
  const active = currentProfileSnapshot()
  const changed = apiKey !== active.apiKey
  return replaceActiveProfile({ ...active, apiKey, modelIds: changed ? [] : active.modelIds }, false)
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

/** Clear credentials when switching service origin or protocol. */
export const setProvider = (value: Provider) => {
  const active = currentProfileSnapshot()
  const provider = normalizeProvider(value)
  const previous = active.provider
  const changed = provider.mode !== previous.mode || provider.baseUrl !== previous.baseUrl
  const resetFeatures = changed || provider.model !== previous.model ||
    reasoningModeFor(provider) !== reasoningModeFor(previous) || searchModeFor(provider) !== searchModeFor(previous)
  return replaceActiveProfile({ ...active, provider, apiKey: changed ? null : active.apiKey,
    modelIds: changed ? [] : active.modelIds }, resetFeatures)
}

export const setModelIds = (modelIds: string[]) => {
  return replaceActiveProfile({ ...currentProfileSnapshot(), modelIds: validModelIds(modelIds) }, false)
}

const currentProfileSnapshot = (): ApiProfile => {
  const state = useSettings.getState()
  return { id: state.activeProfileId, name: state.profiles.find(p => p.id === state.activeProfileId)?.name || 'Default API',
    provider: state.provider, apiKey: state.apiKey, modelIds: state.modelIds }
}

const replaceActiveProfile = (profile: ApiProfile, resetFeatures: boolean) =>
  applyApiProfile(profile, useSettings.getState().profiles.map(p => p.id === profile.id ? profile : p), resetFeatures)

const applyApiProfile = async (profile: ApiProfile, profiles: ApiProfile[], resetFeatures = true) => {
  if (useSettings.getState().credentialBusy) throw new Error('API profile save in progress / API 档案正在保存')
  const document = JSON.stringify({ profiles, activeProfileId: profile.id })
  useSettings.setState({ credentialBusy: true })
  try {
    if (isAndroidVault()) {
      if (useSettings.getState().vaultState !== 'protected') throw new Error('VAULT_NOT_READY')
      await saveVault(nativeVault(), document)
    } else {
      localStorage.setItem(KEYS.apiProfiles, document)
      write(KEYS.provider, JSON.stringify(profile.provider))
      write(KEYS.apiKey, profile.apiKey)
      write(KEYS.modelIds, JSON.stringify(profile.modelIds))
    }
    if (resetFeatures) { write(KEYS.search, 'false'); write(KEYS.thinking, 'false') }
    useSettings.setState({ activeProfileId: profile.id, profiles, provider: profile.provider,
      apiKey: profile.apiKey, modelIds: profile.modelIds, ...(resetFeatures ? { search: false, thinking: false } : {}) })
  } catch {
    throw new Error('Unable to securely save API profiles / 无法保存 API 档案，原配置未切换')
  } finally { useSettings.setState({ credentialBusy: false }) }
}

export const saveApiProfile = (name: string, provider: Provider, apiKey: string, modelIds: string[], createNew: boolean) => {
  const state = useSettings.getState()
  const active = currentProfileSnapshot()
  const saved = state.profiles.map(p => p.id === active.id ? active : p)
  if (createNew && saved.length >= 100) throw new Error('API profile limit (100)')
  const profile: ApiProfile = { id: createNew ? crypto.randomUUID() : active.id,
    name: name.trim().slice(0, 80) || provider.model, provider: normalizeProvider(provider),
    apiKey, modelIds: validModelIds(modelIds) }
  return applyApiProfile(profile, [...saved.filter(p => p.id !== profile.id), profile])
}

export const activateApiProfile = async (id: string) => {
  const state = useSettings.getState()
  if (id === state.activeProfileId) return
  const active = currentProfileSnapshot()
  const profiles = state.profiles.map(p => p.id === active.id ? active : p)
  const target = profiles.find(p => p.id === id)
  if (target) await applyApiProfile(target, profiles)
}

export const deleteActiveApiProfile = async () => {
  const state = useSettings.getState()
  const remaining = state.profiles.filter(p => p.id !== state.activeProfileId)
  if (remaining.length) await applyApiProfile(remaining[0], remaining)
  else {
    const empty: ApiProfile = { id: crypto.randomUUID(), name: 'Default API', provider: DEFAULT_PROVIDER, apiKey: null, modelIds: [] }
    await applyApiProfile(empty, [empty])
  }
}
