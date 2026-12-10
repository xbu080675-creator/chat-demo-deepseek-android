import test from 'node:test'
import assert from 'node:assert/strict'
import { billingUrl, billingOrigin, parseNewApiLog, parseNewApiQuota, parseOpenRouterGeneration, quotaPerUsd, safeRequestId, safeGenerationId } from '../src/services/billingAdapter.ts'

test('allow only fixed routes on the configured HTTPS origin', () => {
  assert.equal(billingOrigin('https://relay.example/v1'), 'https://relay.example')
  assert.equal(billingUrl('https://relay.example/v1', 'newapi-logs'), 'https://relay.example/api/log/token')
  assert.equal(billingUrl('https://relay.example/v1', 'newapi-quota'), 'https://relay.example/api/usage/token/')
  assert.equal(billingUrl('https://openrouter.ai/api/v1', 'openrouter-generation', 'gen-123'), 'https://openrouter.ai/api/v1/generation?id=gen-123')
  assert.throws(() => billingUrl('https://relay.example/v1', 'openrouter-generation', 'gen-123'))
  assert.throws(() => billingUrl('https://openrouter.ai.evil.example/v1', 'openrouter-generation', 'gen-123'))
  assert.throws(() => billingUrl('http://relay.example/v1', 'newapi-logs'))
  assert.throws(() => billingUrl('https://key@relay.example/v1', 'newapi-logs'))
  assert.throws(() => billingUrl('https://relay.example/v1', 'arbitrary'))
  assert.equal(safeRequestId('request 123'), undefined)
  assert.equal(safeGenerationId('gen-123&key=foo'), undefined)
})
test('New API uniquely matches only a consumption request; quota conversion comes from site', () => {
  const row = { type: 2, request_id: 'req-1', quota: 587, prompt_tokens: 368, completion_tokens: 597, model_name: 'example-model' }
  const data = { success: true, data: [{ ...row, request_id: 'req-2' }, row, { ...row, type: 5 }] }
  const divisor = quotaPerUsd({ success: true, data: { quota_per_unit: 500000 } })
  const result = parseNewApiLog(data, 'req-1', divisor)
  assert.equal(result.usd, 0.001174)
  assert.equal(result.output, 597)
  assert.equal(parseNewApiLog(data, 'req-1').usd, undefined)
  assert.throws(() => parseNewApiLog(data, 'req-3'), /NO_MATCH/)
  assert.throws(() => parseNewApiLog({ success: true, data: [row, row] }, 'req-1'), /AMBIGUOUS_REQUEST/)
  assert.throws(() => parseNewApiLog({ success: false, data: [row] }, 'req-1'))
  assert.equal(quotaPerUsd({ success: true, data: { quota_per_unit: 0 } }), undefined)
})
test('unlimited key is not an account balance; missing unit stays raw', () => {
  const data = { code: true, data: { total_available: 500000, total_used: 1000, unlimited_quota: true } }
  const result = parseNewApiQuota(data, 500000)
  assert.equal(result.unlimited, true)
  assert.equal(result.available, undefined)
  assert.equal(result.availableUsd, undefined)
  assert.equal(result.usedUsd, 0.002)
  assert.equal(parseNewApiQuota(data).usedUsd, undefined)
})
test('OpenRouter accepts exact generation ID and zero cost, never a different ID', () => {
  const data = { data: { id: 'gen-abc', total_cost: 0, native_tokens_prompt: 368, native_tokens_completion: 597, native_tokens_reasoning: 102 } }
  assert.equal(parseOpenRouterGeneration(data, 'gen-abc').usd, 0)
  assert.equal(parseOpenRouterGeneration(data, 'gen-abc').reasoning, 102)
  assert.throws(() => parseOpenRouterGeneration(data, 'gen-other'), /NO_MATCH/)
  assert.throws(() => parseOpenRouterGeneration({ data: { id: 'gen-abc', total_cost: null } }, 'gen-abc'))
})
