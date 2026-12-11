import { create } from 'zustand'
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

/** 本机设置，存 localStorage：API Key、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
export type ApiProfile = { id: string; name: string; provider: Provider; apiKey: string | null; modelIds: string[] }

type Settings = {
  chatFontSize: number
  harnessWorkspaceEnabled: boolean
  chatEngine: 'direct' | 'harness'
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
  chatFontSize: 'chat-demo:chat-font-size',
  harnessWorkspaceEnabled: 'chat-demo:harness-workspace-enabled',
  chatEngine: 'chat-demo:chat-engine',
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

const initialApiState = (record = read(KEYS.apiProfiles), strict = false) => {
  // One atomic record binds the active ID to its endpoint and credential.
  // Legacy single-provider values are used only before the first profile save.
  const profiles: ApiProfile[] = []
  try {
    const saved = JSON.parse(record ?? 'null')
    if (Array.isArray(saved?.profiles)) for (const item of saved.profiles.slice(0, 100)) {
      if (!item || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' ||
          profiles.some(p => p.id === item.id)) continue
      try {
        profiles.push({ id: item.id, name: item.name.slice(0, 80), provider: normalizeProvider(item.provider),
          apiKey: typeof item.apiKey === 'string' ? item.apiKey : null, modelIds: validModelIds(item.modelIds) })
      } catch { /* ignore malformed profile */ }
    }
    if (strict && (!Array.isArray(saved?.profiles) || profiles.length !== saved.profiles.length || !profiles.some(p => p.id === saved.activeProfileId))) throw new Error('INVALID_VAULT_RECORD')
    if (profiles.length) {
      const active = profiles.find(p => p.id === saved.activeProfileId) ?? profiles[0]
      return { provider: active.provider, apiKey: active.apiKey, modelIds: active.modelIds, activeProfileId: active.id, profiles }
    }
  } catch (error) { if (strict) throw error /* preserve existing single-provider configuration on web */ }
  if (strict) throw new Error('INVALID_VAULT_RECORD')
  let provider = DEFAULT_PROVIDER
  let modelIds: string[] = []
  try { provider = normalizeProvider(JSON.parse(read(KEYS.provider) ?? 'null') ?? DEFAULT_PROVIDER) } catch { /* legacy default */ }
  try { modelIds = validModelIds(JSON.parse(read(KEYS.modelIds) ?? '[]')) } catch { /* invalid cache */ }
  const apiKey = read(KEYS.apiKey)
  const active: ApiProfile = { id: 'legacy', name: 'Default API', provider, apiKey, modelIds }
  return { provider, apiKey, modelIds, activeProfileId: active.id, profiles: [active] }
}

type VaultBridge = {
  loadProfiles(): Promise<{exists: boolean; record?: string}>
  storeProfiles(options: {record: string}): Promise<{verified: boolean}>
}
function androidPlatform(): boolean {
  const cap = (typeof window === 'undefined' ? undefined : (window as Window & {Capacitor?: {getPlatform?: () => string; isNativePlatform?: () => boolean}}).Capacitor)
  return cap?.getPlatform?.() === 'android' || Boolean(cap?.isNativePlatform?.())
}
function vaultBridge(): VaultBridge {
  const cap = (window as Window & {Capacitor?: {Plugins?: {ChatDemoVault?: VaultBridge}}}).Capacitor
  const bridge = cap?.Plugins?.ChatDemoVault
  if (!bridge) throw new Error('VAULT_BRIDGE_UNAVAILABLE')
  return bridge
}
let vaultReady = false
let vaultSaving = false
let initializingVault: Promise<void> | undefined
function scrubLegacyRecords() {
  for (const key of [KEYS.apiProfiles, KEYS.apiKey]) {
    localStorage.removeItem(key)
    if (localStorage.getItem(key) !== null) throw new Error('VAULT_MIGRATION_CLEANUP_FAILED')
  }
}
export function usesSystemKeyVault(): boolean { return androidPlatform() }

export const useSettings = create<Settings>(() => ({
  ...initialApiState(),
  chatFontSize: Math.round(Math.max(14,Math.min(22,Number(read(KEYS.chatFontSize))||16))),
  harnessWorkspaceEnabled: read(KEYS.harnessWorkspaceEnabled)==='true',
  chatEngine: androidPlatform() && read(KEYS.chatEngine) === 'harness' ? 'harness' : 'direct',
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
}))

/** Boot barrier: do not render chat or use old plaintext until migration is verified.
 * Native vault is authoritative after first commit, even if legacy cleanup was interrupted.
 * On failure no new key is saved in localStorage and no vault is reset. */
export function initializeApiVault(): Promise<void> {
  if (!androidPlatform() || vaultReady) return Promise.resolve()
  if (initializingVault) return initializingVault
  initializingVault = (async () => {
    const bridge = vaultBridge()
    const saved = await bridge.loadProfiles()
    let state: ReturnType<typeof initialApiState>
    if (saved.exists) {
      if (typeof saved.record !== 'string') throw new Error('VAULT_READ_FAILED')
      state = initialApiState(saved.record, true)
    } else {
      const raw = localStorage.getItem(KEYS.apiProfiles)
      state = initialApiState(raw, raw !== null)
      const record = JSON.stringify({profiles: state.profiles, activeProfileId: state.activeProfileId})
      const written = await bridge.storeProfiles({record})
      if (!written.verified) throw new Error('VAULT_WRITE_FAILED')
      const check = await bridge.loadProfiles()
      if (!check.exists || check.record !== record) throw new Error('VAULT_VERIFY_FAILED')
    }
    scrubLegacyRecords()
    vaultReady = true
    useSettings.setState(state)
  })().finally(() => { initializingVault = undefined })
  return initializingVault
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

export const setHarnessWorkspaceEnabled = (enabled:boolean) => {
  write(KEYS.harnessWorkspaceEnabled,enabled?'true':'false')
  useSettings.setState({harnessWorkspaceEnabled:enabled})
}

export const setChatEngine = (engine: 'direct' | 'harness') => {
  const next = androidPlatform() ? engine : 'direct'
  write(KEYS.chatEngine, next)
  useSettings.setState({chatEngine: next})
  if(next==='harness'){
    const provider=useSettings.getState().provider
    if(reasoningModeFor(provider)==='none')setThinking(false)
    if(searchModeFor(provider)!=='openai-web')setSearch(false)
  }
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

const updateApiState = (profile: ApiProfile, profiles: ApiProfile[], resetFeatures: boolean) => {
  if (resetFeatures) { write(KEYS.search, 'false'); write(KEYS.thinking, 'false') }
  useSettings.setState({ activeProfileId: profile.id, profiles, provider: profile.provider,
    apiKey: profile.apiKey, modelIds: profile.modelIds, ...(resetFeatures ? { search: false, thinking: false } : {}) })
}

const applyApiProfile = (profile: ApiProfile, profiles: ApiProfile[], resetFeatures = true): void | Promise<void> => {
  if (androidPlatform()) {
    if (!vaultReady || vaultSaving) throw new Error('Credential vault unavailable or busy / 系统密钥库未就绪或正在保存')
    vaultSaving = true
    return (async () => {
      const record = JSON.stringify({profiles, activeProfileId: profile.id})
      const result = await vaultBridge().storeProfiles({record})
      if (!result.verified) throw new Error('Vault save failed / 系统密钥库保存失败')
      updateApiState(profile, profiles, resetFeatures)
    })().finally(() => { vaultSaving = false })
  }
  // Browser-only compatibility: no Android Keystore is available. A failed atomic write must not switch state.
  try {
    localStorage.setItem(KEYS.apiProfiles, JSON.stringify({ profiles, activeProfileId: profile.id }))
  } catch {
    throw new Error('Unable to save API profiles / 无法保存 API 档案，请检查本机存储空间')
  }
  // Mirror the active profile for backward compatibility. The atomic record is authoritative.
  write(KEYS.provider, JSON.stringify(profile.provider))
  write(KEYS.apiKey, profile.apiKey)
  write(KEYS.modelIds, JSON.stringify(profile.modelIds))
  updateApiState(profile, profiles, resetFeatures)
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

export const activateApiProfile = (id: string) => {
  const state = useSettings.getState()
  if (id === state.activeProfileId) return
  const active = currentProfileSnapshot()
  const profiles = state.profiles.map(p => p.id === active.id ? active : p)
  const target = profiles.find(p => p.id === id)
  if (target) return applyApiProfile(target, profiles)
}

export const deleteActiveApiProfile = () => {
  const state = useSettings.getState()
  const remaining = state.profiles.filter(p => p.id !== state.activeProfileId)
  if (remaining.length) return applyApiProfile(remaining[0], remaining)
  else {
    const empty: ApiProfile = { id: crypto.randomUUID(), name: 'Default API', provider: DEFAULT_PROVIDER, apiKey: null, modelIds: [] }
    return applyApiProfile(empty, [empty])
  }
}

export function setChatFontSize(value:number){if(!Number.isInteger(value)||value<14||value>22)return;write(KEYS.chatFontSize,String(value));useSettings.setState({chatFontSize:value})}
