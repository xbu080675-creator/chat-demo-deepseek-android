/** User-supplied price per million tokens and CNY per billing currency unit.
 * This is an estimate, never an invoice or an inferred price. */
export type TokenPricing = {
  currency: string
  exchangeRate: number
  input: number
  output: number
  cached?: number
  cacheWrite?: number
}

type Counts = { input?: number; output?: number; cached?: number; uncached?: number; cacheWrite?: number; reasoning?: number }
const rate = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1e9
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

export function normalizePricing(value: unknown): TokenPricing | undefined {
  if (!value || typeof value !== 'object') return undefined
  const p = value as Partial<TokenPricing>
  if (typeof p.currency !== 'string' || !/^[A-Z]{3}$/.test(p.currency) ||
      !rate(p.exchangeRate) || p.exchangeRate === 0 || !rate(p.input) || !rate(p.output) ||
      (p.cached !== undefined && !rate(p.cached)) || (p.cacheWrite !== undefined && !rate(p.cacheWrite))) return undefined
  return { currency: p.currency, exchangeRate: p.currency === 'CNY' ? 1 : p.exchangeRate, input: p.input, output: p.output,
    ...(p.cached !== undefined ? { cached: p.cached } : {}), ...(p.cacheWrite !== undefined ? { cacheWrite: p.cacheWrite } : {}) }
}

export function estimateTokenCost(counts: Counts | undefined, value: unknown, protocol: string) {
  const p = normalizePricing(value)
  if (!p || !counts || !count(counts.input) || !count(counts.output)) return undefined
  let input = counts.input * p.input
  // Without an explicit cache price, use the ordinary input price for all input.
  // Never assume missing cache counts are zero when differentiated rates are used.
  if (p.cached !== undefined) {
    if (!count(counts.cached)) return undefined
    input += counts.cached * (p.cached - p.input)
  }
  if (p.cacheWrite !== undefined && protocol !== 'openai') {
    if (!count(counts.cacheWrite)) return undefined
    input += counts.cacheWrite * (p.cacheWrite - p.input)
  }
  const cached = counts.cached
  const write = protocol === 'openai' ? 0 : counts.cacheWrite
  if ((count(cached) && cached > counts.input) ||
      (count(write) && write > counts.input) ||
      (count(cached) && count(write) && cached + write > counts.input)) return undefined
  const base = (input + counts.output * p.output) / 1e6
  const cny = base * p.exchangeRate
  if (!Number.isFinite(cny) || cny < 0) return undefined
  return { base, cny, currency: p.currency }
}
