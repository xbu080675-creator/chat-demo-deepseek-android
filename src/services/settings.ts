import { create } from 'zustand'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type ProviderMode = 'deepseek' | 'openai' | 'anthropic'
export type ReasoningMode = 'none' | 'effort' | 'thinking' | 'budget' | 'adaptive'
export type SearchMode = 'none' | 'openai-web' | 'anthropic-web'
export type Provider = { mode: ProviderMode; baseUrl: string; model: string; reasoningMode?: ReasoningMode; searchMode?: SearchMode; deliveryMode?: 'stream' | 'buffered'; requestUsage?: boolean; mathFormatting?: boolean }

export const reasoningModeFor = (provider: Provider): ReasoningMode =>
  provider.mode === 'openai' ? (provider.reasoningMode === 'none' || provider.reasoningMode === 'thinking' ? provider.reasoningMode : 'effort') :
  provider.mode === 'anthropic' ? (provider.reasoningMode === 'none' || provider.reasoningMode === 'adaptive' ? provider.reasoningMode : 'budget') : 'none'

export const searchModeFor = (provider: Provider): SearchMode =>
  provider.mode === 'openai' && provider.searchMode === 'openai-web' ? 'openai-web' :
  provider.mode === 'anthropic' && provider.searchMode === 'anthropic-web' ? 'anthropic-web' : 'none'
export const DEFAULT_PROVIDER: Provider = {
  mode: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash',
}

export const normalizeProvider = (provider: Provider): Provider => {
  const model = provider.model.trim()
  if (!model || model.length > 256) throw new Error('Model ID is required')
  if (provider.mode === 'deepseek') return { ...DEFAULT_PROVIDER, model }
  if (provider.mode !== 'openai' && provider.mode !== 'anthropic') throw new Error('Unsupported API protocol')
  const url = new URL(provider.baseUrl.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS base URL without credentials, query or fragment')
  }
  const baseUrl = url.href.replace(/\/+$/, '').replace(/\/(chat\/completions|messages|models)$/, '')
  return { mode: provider.mode, baseUrl, model, reasoningMode: reasoningModeFor(provider), searchMode: searchModeFor(provider), deliveryMode: provider.deliveryMode === 'buffered' ? 'buffered' : 'stream', requestUsage: provider.mode === 'openai' && provider.requestUsage === true, mathFormatting: provider.mathFormatting !== false }
}

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 本机设置，存 localStorage：API Key、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
type Settings = {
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

export const useSettings = create<Settings>(() => ({
  apiKey: read(KEYS.apiKey),
  provider: (() => {
    try { return normalizeProvider(JSON.parse(read(KEYS.provider) ?? 'null') ?? DEFAULT_PROVIDER) }
    catch { return DEFAULT_PROVIDER }
  })(),
  modelIds: (() => {
    try {
      const value: unknown = JSON.parse(read(KEYS.modelIds) ?? '[]')
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 256) : []
    } catch { return [] }
  })(),
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
}))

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
  const changed = apiKey !== useSettings.getState().apiKey
  if (changed) write(KEYS.modelIds, null)
  write(KEYS.apiKey, apiKey)
  useSettings.setState({ apiKey, ...(changed ? { modelIds: [] } : {}) })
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
  const provider = normalizeProvider(value)
  const previous = useSettings.getState().provider
  const changed = provider.mode !== previous.mode || provider.baseUrl !== previous.baseUrl
  if (changed) {
    write(KEYS.apiKey, null)
    write(KEYS.modelIds, null)
  }
  const resetFeatures = changed || provider.model !== previous.model ||
    reasoningModeFor(provider) !== reasoningModeFor(previous) || searchModeFor(provider) !== searchModeFor(previous)
  write(KEYS.provider, JSON.stringify(provider))
  if (resetFeatures) { write(KEYS.search, 'false'); write(KEYS.thinking, 'false') }
  useSettings.setState({ provider, ...(changed ? { apiKey: null, modelIds: [] } : {}), ...(resetFeatures ? { search: false, thinking: false } : {}) })
}

export const setModelIds = (modelIds: string[]) => {
  const ids = [...new Set(modelIds)].slice(0, 10000)
  write(KEYS.modelIds, JSON.stringify(ids))
  useSettings.setState({ modelIds: ids })
}
