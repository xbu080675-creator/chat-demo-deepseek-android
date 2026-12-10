/** Explicit, read-only provider adapters; no guessed invoices or time-based matching. */
export type BillingAdapter = 'none' | 'new-api' | 'openrouter'
export type BillingRoute = 'newapi-logs' | 'newapi-quota' | 'newapi-status' | 'openrouter-generation'
export type BillingReference = { profileId: string; origin: string; requestId?: string; generationId?: string }
export type BillingRecord = { source: 'new-api' | 'openrouter'; input?: number; output?: number; cached?: number; reasoning?: number; quota?: number; usd?: number; model?: string }
export type KeyQuota = { available?: number; used?: number; unlimited: boolean; availableUsd?: number; usedUsd?: number }

const record = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined
const amount = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined
const count = (v: unknown): number | undefined => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined
export const safeRequestId = (v: unknown): string | undefined =>
  typeof v === 'string' && /^[A-Za-z0-9._:-]{1,256}$/.test(v) ? v : undefined
export const safeGenerationId = (v: unknown): string | undefined =>
  typeof v === 'string' && /^gen-[A-Za-z0-9-]{1,124}$/.test(v) ? v : undefined

export function billingOrigin(base: string): string {
  const u = new URL(base)
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('INVALID_ORIGIN')
  return u.origin
}

export function billingUrl(base: string, route: BillingRoute, generationId?: string): string {
  const origin = billingOrigin(base)
  if (route === 'openrouter-generation') {
    const id = safeGenerationId(generationId)
    if (origin !== 'https://openrouter.ai' || !id) throw new Error('INVALID_GENERATION')
    return origin + '/api/v1/generation?id=' + encodeURIComponent(id)
  }
  const paths = { 'newapi-logs': '/api/log/token', 'newapi-quota': '/api/usage/token/', 'newapi-status': '/api/status' }
  if (!Object.hasOwn(paths, route)) throw new Error('INVALID_ROUTE')
  return origin + paths[route]
}

export function quotaPerUsd(value: unknown): number | undefined {
  const root = record(value)
  if (!root || (root.success !== true && root.code !== true)) return undefined
  const q = amount(record(root.data)?.quota_per_unit)
  return q !== undefined && q > 0 ? q : undefined
}

export function parseNewApiQuota(value: unknown, perUsd?: number): KeyQuota {
  const root = record(value)
  const data = record(root?.data)
  if (!data || (root?.success !== true && root?.code !== true) || typeof data.unlimited_quota !== 'boolean') throw new Error('UNSUPPORTED_RESPONSE')
  const available = count(data.total_available), used = count(data.total_used)
  if (available === undefined && used === undefined && !data.unlimited_quota) throw new Error('UNSUPPORTED_RESPONSE')
  const divisor = amount(perUsd)
  return { available: data.unlimited_quota ? undefined : available, used, unlimited: data.unlimited_quota,
    availableUsd: !data.unlimited_quota && available !== undefined && divisor ? available / divisor : undefined,
    usedUsd: used !== undefined && divisor ? used / divisor : undefined }
}

export function parseNewApiLog(value: unknown, id: string, perUsd?: number): BillingRecord {
  if (!safeRequestId(id)) throw new Error('NO_REQUEST_ID')
  const root = record(value)
  if (!root || (root.success !== true && root.code !== true) || !Array.isArray(root.data)) throw new Error('UNSUPPORTED_RESPONSE')
  // Only a unique consumption log with the exact relay request ID is a match.
  const matches = root.data.map(record).filter(row => row?.type === 2 && row.request_id === id)
  if (matches.length !== 1) throw new Error(matches.length ? 'AMBIGUOUS_REQUEST' : 'NO_MATCH')
  const row = matches[0]!
  const quota = count(row.quota)
  const divisor = amount(perUsd)
  return { source: 'new-api', quota, usd: quota !== undefined && divisor ? quota / divisor : undefined,
    input: count(row.prompt_tokens), output: count(row.completion_tokens),
    model: typeof row.model_name === 'string' ? row.model_name.slice(0, 256) : undefined }
}

export function parseOpenRouterGeneration(value: unknown, id: string): BillingRecord {
  const data = record(record(value)?.data)
  if (!data || !safeGenerationId(id) || data.id !== id) throw new Error('NO_MATCH')
  const usd = amount(data.total_cost)
  if (usd === undefined) throw new Error('UNSUPPORTED_RESPONSE')
  return { source: 'openrouter', usd, input: count(data.native_tokens_prompt) ?? count(data.tokens_prompt),
    output: count(data.native_tokens_completion) ?? count(data.tokens_completion),
    cached: count(data.native_tokens_cached), reasoning: count(data.native_tokens_reasoning),
    model: typeof data.model === 'string' ? data.model.slice(0, 256) : undefined }
}
