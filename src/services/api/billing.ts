import { billingUrl, billingOrigin, parseNewApiLog, parseNewApiQuota, parseOpenRouterGeneration, quotaPerUsd, safeRequestId, safeGenerationId, type BillingRoute, type BillingReference } from '../billingAdapter.js'
import type { ApiProfile } from '../settings.js'

type NativeBilling = { query(options: { base: string; route: BillingRoute; key: string; generationId?: string }): Promise<{ body: string }> }

async function query(profile: ApiProfile, route: BillingRoute, generationId?: string): Promise<unknown> {
  const base = profile.provider.baseUrl
  const url = billingUrl(base, route, generationId)
  const key = route === 'newapi-status' ? '' : profile.apiKey ?? ''
  if (route !== 'newapi-status' && !/^[\x21-\x7e]+$/.test(key)) throw new Error('INVALID_KEY')
  const native = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { ChatDemoBilling?: NativeBilling } } }).Capacitor
  if (native?.isNativePlatform?.()) {
    if (!native.Plugins?.ChatDemoBilling) throw new Error('BRIDGE_UNAVAILABLE')
    const result = await native.Plugins.ChatDemoBilling.query({ base, route, key, generationId })
    try { return JSON.parse(result.body) } catch { throw new Error('UNSUPPORTED_RESPONSE') }
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 25000)
  try {
    const response = await fetch(url, { method: 'GET', redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) } })
    if (!response.ok) throw new Error('HTTP_' + response.status)
    if (!response.body) throw new Error('UNSUPPORTED_RESPONSE')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let size = 0, body = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 4 * 1024 * 1024) throw new Error('TOO_LARGE')
        body += decoder.decode(value, { stream: true })
      }
      body += decoder.decode()
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
    try { return JSON.parse(body) } catch { throw new Error('UNSUPPORTED_RESPONSE') }
  } finally { window.clearTimeout(timer) }
}

const getDivisor = async (profile: ApiProfile) => {
  try { return quotaPerUsd(await query(profile, 'newapi-status')) } catch { return undefined }
}

export const queryKeyQuota = async (profile: ApiProfile) => {
  if (profile.provider.billingAdapter !== 'new-api') throw new Error('ADAPTER_DISABLED')
  const value = await query(profile, 'newapi-quota')
  return parseNewApiQuota(value, await getDivisor(profile))
}

export const queryRequestBill = async (profile: ApiProfile, ref: BillingReference) => {
  if (profile.id !== ref.profileId || billingOrigin(profile.provider.baseUrl) !== ref.origin) throw new Error('PROFILE_MISMATCH')
  if (profile.provider.billingAdapter === 'new-api') {
    const id = safeRequestId(ref.requestId)
    if (!id) throw new Error('NO_REQUEST_ID')
    const logs = await query(profile, 'newapi-logs')
    // Fail before making a second request if the log cannot be matched.
    const matched = parseNewApiLog(logs, id)
    const divisor = await getDivisor(profile)
    return { ...matched, usd: matched.quota !== undefined && divisor ? matched.quota / divisor : undefined }
  }
  if (profile.provider.billingAdapter === 'openrouter') {
    const id = safeGenerationId(ref.generationId)
    if (!id) throw new Error('NO_REQUEST_ID')
    return parseOpenRouterGeneration(await query(profile, 'openrouter-generation', id), id)
  }
  throw new Error('ADAPTER_DISABLED')
}

export const billingError = (error: unknown, zh: boolean): string => {
  const code = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : ''
  const messages: Record<string, [string, string]> = {
    NO_REQUEST_ID: ['没有可核对的请求 ID，不能匹配账单。', 'No matching request ID available.'],
    NO_MATCH: ['未找到对应消费记录，日志可能尚未入库或已经过期。可稍后手动重试。', 'No matching charge yet; the record may be delayed or expired. Retry manually later.'],
    AMBIGUOUS_REQUEST: ['存在多条对应记录，不能确定单次费用。', 'Multiple matching records; the charge is ambiguous.'],
    PROFILE_MISMATCH: ['原 API 档案已变更或不存在，停止查询。', 'Original API profile changed or is missing.'],
    UNSUPPORTED_RESPONSE: ['此站点没有返回兼容的账单数据。', 'The provider returned an unsupported billing response.'],
    ADAPTER_DISABLED: ['请先在原 API 档案中启用账单适配器。', 'Enable billing on the original API profile first.'],
    INVALID_GENERATION: ['OpenRouter 仅支持官方域名和有效生成 ID。', 'OpenRouter requires its official domain and valid generation ID.'],
    INVALID_KEY: ['API 密钥不可用。', 'API key unavailable.'],
    TOO_LARGE: ['账单响应超过 4 MiB 限制。', 'Billing response exceeds 4 MiB.'],
    HTTP_401: ['账单接口鉴权失败。', 'Billing authentication failed.'],
    HTTP_403: ['账单接口未授权或被站点关闭。', 'Billing access denied or disabled by the provider.'],
    HTTP_404: ['账单接口或记录不存在。', 'Billing endpoint or record not found.'],
    HTTP_429: ['账单接口限流，请稍后手动重试。', 'Billing query rate-limited; retry manually later.'],
  }
  return messages[code]?.[zh ? 0 : 1] ?? (zh ? '账单查询失败；本地 Token 统计不受影响。' : 'Billing query failed; local token statistics are unaffected.')
}
