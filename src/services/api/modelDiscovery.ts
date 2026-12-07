import { DEFAULT_PROVIDER, normalizeProvider, type ProviderMode } from '../settings.js'

type Endpoint = { mode: ProviderMode; baseUrl: string }
const MAX_BYTES = 4 * 1024 * 1024

export const normalizeApiKey = (raw: string) => {
  const key = raw.trim().replace(/^Bearer\s+/i, '').trim()
  if (!key || !/^[\x21-\x7e]+$/.test(key)) throw new Error('INVALID_KEY')
  return key
}

// A bare generic origin gets the conventional /v1; explicit paths are retained.
export const canonicalModelBase = (mode: ProviderMode, raw: string) => {
  if (mode === 'deepseek') return DEFAULT_PROVIDER.baseUrl
  const url = new URL(raw.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('INVALID_URL')
  if (url.pathname === '/') url.pathname = '/v1'
  return normalizeProvider({ mode, baseUrl: url.href, model: 'placeholder' }).baseUrl
}

type NativeModels = {
  fetchModels: (options: { url: string; key: string; anthropic: boolean }) => Promise<{ ids: string[] }>
}

export const discoverModels = async (endpoint: Endpoint, rawKey: string): Promise<string[]> => {
  const key = normalizeApiKey(rawKey)
  const base = endpoint.baseUrl
  const url = base + '/models'
  const anthropic = endpoint.mode === 'anthropic'
  const native = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { ChatDemoModels?: NativeModels } } }).Capacitor
  let ids: unknown
  if (native?.isNativePlatform?.() && native.Plugins?.ChatDemoModels) {
    ids = (await native.Plugins.ChatDemoModels.fetchModels({ url, key, anthropic })).ids
  } else {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 35000)
    try {
      const response = await fetch(url, {
        method: 'GET', redirect: 'error', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', ...(anthropic ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { Authorization: `Bearer ${key}` }) },
      })
      if (!response.ok) throw new Error('HTTP_' + response.status)
      if (!response.body) throw new Error('INVALID_RESPONSE')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let size = 0
      let body = ''
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > MAX_BYTES) throw new Error('TOO_LARGE')
          body += decoder.decode(value, { stream: true })
        }
        body += decoder.decode()
      } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
      }
      const result = JSON.parse(body) as { data?: { id?: unknown }[] }
      if (!Array.isArray(result.data)) throw new Error('INVALID_RESPONSE')
      ids = result.data.map(item => item?.id)
    } finally { window.clearTimeout(timer) }
  }
  if (!Array.isArray(ids)) throw new Error('INVALID_RESPONSE')
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 256))].sort((a,b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).slice(0,10000)
}

export const modelDiscoveryError = (error: unknown, zh: boolean) => {
  const code = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : ''
  const status = /^HTTP_(\d{3})$/.exec(code)?.[1]
  if (status) {
    const reason = status === '401' ? (zh ? '服务端拒绝鉴权，请检查 Key、地址及协议' : 'Authentication failed; check the key, URL and protocol')
      : status === '403' ? (zh ? '密钥权限不足' : 'Insufficient permission')
      : status === '404' || status === '405' ? (zh ? '服务未提供模型列表，仍可手动填写 ID' : 'Model list unavailable; enter an ID manually')
      : status === '429' ? (zh ? '请求过于频繁' : 'Rate limited')
      : (zh ? '模型列表请求失败' : 'Model list request failed')
    return `HTTP ${status} · GET /models · ${reason}`
  }
  if (code === 'INVALID_KEY') return zh ? '请输入有效的 API Key（不能包含空格或换行）' : 'Enter a valid API key without spaces or newlines'
  if (code === 'INVALID_URL' || error instanceof TypeError && code === 'Invalid URL') return zh ? '请输入有效的 HTTPS API 地址' : 'Enter a valid HTTPS API URL'
  if (code === 'TOO_LARGE') return zh ? '模型列表响应过大' : 'Model list is too large'
  if (code === 'INVALID_RESPONSE') return zh ? '模型列表格式不兼容，可手动填写 ID' : 'Unsupported model list format; enter an ID manually'
  return zh ? '无法获取模型列表，请检查网络、地址和服务权限' : 'Could not load models; check the network, URL and permissions'
}
