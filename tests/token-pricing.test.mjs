import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePricing, estimateTokenCost } from '../src/services/tokenPricing.ts'

const p = { currency: 'USD', exchangeRate: 7, input: 2, output: 8 }

test('user exchange rate and different input/output rates', () => {
  assert.deepEqual(estimateTokenCost({ input: 100000, output: 25000 }, p, 'openai'),
    { base: 0.4, cny: 2.8000000000000003, currency: 'USD' })
})
test('cached input and reasoning are not counted twice', () => {
  const cost = estimateTokenCost({ input: 100000, output: 25000, cached: 50000, reasoning: 10000 }, { ...p, cached: 1 }, 'openai')
  assert.ok(Math.abs(cost.cny - 2.45) < 1e-10)
})
test('Anthropic cache write is part of total input', () => {
  const cost = estimateTokenCost({ input: 100000, output: 25000, cached: 50000, cacheWrite: 10000 }, { ...p, cached: 1, cacheWrite: 4 }, 'anthropic')
  assert.ok(Math.abs(cost.cny - 2.59) < 1e-10)
})
test('missing breakdown or invalid counts never become zero cost', () => {
  assert.equal(estimateTokenCost({ output: 100 }, p, 'anthropic'), undefined)
  assert.equal(estimateTokenCost({ input: 100, output: 100 }, { ...p, cached: 1 }, 'openai'), undefined)
  assert.equal(estimateTokenCost({ input: 100, output: 100, cached: 200 }, p, 'openai'), undefined)
  assert.equal(estimateTokenCost({ input: 100, output: 100 }, undefined, 'openai'), undefined)
})
test('free prices are valid, negative or invalid prices are not', () => {
  assert.equal(estimateTokenCost({ input: 1, output: 1 }, { ...p, input: 0, output: 0 }, 'openai').cny, 0)
  assert.equal(normalizePricing({ ...p, input: -1 }), undefined)
  assert.equal(normalizePricing({ ...p, exchangeRate: 0 }), undefined)
  assert.equal(normalizePricing({ ...p, currency: 'CNY' }).exchangeRate, 1)
})
