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


test('Android vault migration is verified before cleanup; save and restart avoid plaintext persistence', async () => {
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/src/')) {
      const candidate = new URL(specifier.slice(0,-3)+'.ts',context.parentURL)
      if (existsSync(candidate)) return next(candidate.href,context)
    }
    return next(specifier,context)
  } })
  const a={id:'legacy',name:'A',provider:{mode:'openai',baseUrl:'https://a.example/v1',model:'a'},apiKey:'fixture-A',modelIds:['a']}
  const b={id:'other',name:'B',provider:{mode:'anthropic',baseUrl:'https://b.example/v1',model:'b'},apiKey:'fixture-B',modelIds:['b']}
  const raw=JSON.stringify({profiles:[a,b],activeProfileId:a.id})
  const values=new Map([['chat-demo:api-profile-state-v1',raw],['chat-demo:api-key','fixture-A']])
  let encryptedRecord, rejectWrite=true, rejectRead=false
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)
  }})
  Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{getPlatform:()=> 'android',Plugins:{ChatDemoVault:{
    loadProfiles:async()=>{if(rejectRead)throw Error('VAULT_READ_FAILED');return encryptedRecord===undefined?{exists:false}:{exists:true,record:encryptedRecord}},
    storeProfiles:async({record})=>{if(rejectWrite)throw Error('VAULT_WRITE_FAILED');encryptedRecord=record;return {verified:true}}
  }}}}})
  try {
    const s=await import('../src/services/settings.ts?android-vault-test')
    await assert.rejects(s.initializeApiVault())
    assert.equal(values.get('chat-demo:api-profile-state-v1'),raw)
    assert.equal(values.get('chat-demo:api-key'),'fixture-A')
    rejectWrite=false
    await s.initializeApiVault()
    assert.equal(s.useSettings.getState().apiKey,'fixture-A')
    assert.equal(s.useSettings.getState().profiles.length,2)
    assert.equal(values.has('chat-demo:api-profile-state-v1'),false)
    assert.equal(values.has('chat-demo:api-key'),false)
    rejectWrite=true
    await assert.rejects(Promise.resolve(s.activateApiProfile('other')))
    assert.equal(s.useSettings.getState().activeProfileId,'legacy')
    rejectWrite=false
    await s.activateApiProfile('other')
    assert.equal(s.useSettings.getState().apiKey,'fixture-B')
    assert.equal(JSON.parse(encryptedRecord).activeProfileId,'other')
    assert.doesNotMatch(JSON.stringify([...values]),/fixture-[AB]/)
    // Interrupted cleanup must never overwrite a valid native vault.
    values.set('chat-demo:api-profile-state-v1',raw)
    const restarted=await import('../src/services/settings.ts?android-vault-restart')
    rejectRead=true
    await assert.rejects(restarted.initializeApiVault())
    assert.equal(values.get('chat-demo:api-profile-state-v1'),raw)
    rejectRead=false
    await restarted.initializeApiVault()
    assert.equal(restarted.useSettings.getState().activeProfileId,'other')
    assert.equal(restarted.useSettings.getState().apiKey,'fixture-B')
    await restarted.deleteActiveApiProfile()
    assert.equal(JSON.parse(encryptedRecord).profiles.length,1)
    assert.doesNotMatch(encryptedRecord,/fixture-B/)
    assert.doesNotMatch(JSON.stringify([...values]),/fixture-[AB]/)
  } finally { delete globalThis.window; hook.deregister() }
})
