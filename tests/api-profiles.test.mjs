import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'

// The application uses NodeNext .js specifiers for TypeScript source files.
// Node 24 test runner strips types; resolve only existing local .ts source.
const hook = registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/src/')) {
    const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
    if (existsSync(candidate)) return next(candidate.href, context)
  }
  return next(specifier, context)
} })

test('legacy migration, profile switching, persistence, deletion and failed writes', async () => {
  const values = new Map([
    ['chat-demo:api-key', 'test-key-A'],
    ['chat-demo:provider', JSON.stringify({ mode: 'openai', baseUrl: 'https://a.example/v1', model: 'model-a' })],
    ['chat-demo:model-ids', JSON.stringify(['model-a'])],
  ])
  let failWrite = false
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { if (failWrite) throw new Error('QuotaExceeded'); values.set(key, value) },
    removeItem: key => values.delete(key),
  } })
  try {
    const { useSettings, saveApiProfile, activateApiProfile, deleteActiveApiProfile } = await import('../src/services/settings.ts')
    const get = useSettings.getState
    assert.equal(get().apiKey, 'test-key-A')
    assert.equal(get().profiles.length, 1)
    const legacy = get().activeProfileId
    const pricing = { currency: 'USD', exchangeRate: 7, input: 2, output: 8 }
    saveApiProfile('B', { mode: 'anthropic', baseUrl: 'https://b.example/v1', model: 'model-b', prices: { 'model-b': pricing } }, 'test-key-B', ['model-b'], true)
    const b = get().activeProfileId
    assert.equal(get().apiKey, 'test-key-B')
    assert.deepEqual(get().provider.prices['model-b'], pricing)
    assert.equal(get().profiles.length, 2)
    activateApiProfile(legacy)
    assert.equal(get().provider.baseUrl, 'https://a.example/v1')
    assert.equal(get().apiKey, 'test-key-A')
    assert.deepEqual(get().modelIds, ['model-a'])
    failWrite = true
    assert.throws(() => activateApiProfile(b))
    assert.equal(get().activeProfileId, legacy)
    assert.equal(get().apiKey, 'test-key-A')
    failWrite = false
    activateApiProfile(b)
    const restored = await import('../src/services/settings.ts?restart')
    assert.equal(restored.useSettings.getState().activeProfileId, b)
    assert.equal(restored.useSettings.getState().apiKey, 'test-key-B')
    assert.deepEqual(restored.useSettings.getState().provider.prices['model-b'], pricing)
    deleteActiveApiProfile()
    assert.equal(get().apiKey, 'test-key-A')
    assert.equal(get().profiles.length, 1)
    assert.ok(!JSON.stringify([...values]).includes('test-key-B'))
  } finally {
    hook.deregister()
  }
})
