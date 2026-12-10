import test from 'node:test'
import assert from 'node:assert/strict'
import { harnessProviderPreview } from '../src/services/harness/provider.ts'

const profile = { id: 'abc-123', name: 'Relay', apiKey: 'never-serialize-this-key', provider: {
  mode: 'openai', baseUrl: 'https://relay.example/v1', model: 'gpt-custom',
  requestUsage: true, prices: { 'gpt-custom': { input: 2, output: 10 } },
} }
test('maps custom endpoint and model through documented pi-ai fields without secrets', () => {
  const result = harnessProviderPreview(profile)
  assert.equal(result.status, 'preview')
  assert.equal(result.protocol, 'openai-completions')
  const route = result.patch[0].config.providers[result.providerId]
  assert.equal(route.baseURL, 'https://relay.example/v1')
  assert.deepEqual(route.models, [{id:'gpt-custom',input:['text']}])
  assert.match(route.apiKeyEnv, /^CHATDEMO_DSH_[A-F0-9]+$/)
  assert.doesNotMatch(JSON.stringify(result), /never-serialize|requestUsage|prices/)
})
test('anthropic relays remain distinct; profile identity survives name/model changes', () => {
  const a = harnessProviderPreview(profile)
  const b = harnessProviderPreview({...profile, name:'Renamed', provider:{...profile.provider, mode:'anthropic',model:'claude-custom'}})
  assert.equal(b.protocol, 'anthropic-messages')
  assert.equal(a.providerId, b.providerId)
  assert.notEqual(a.providerId, harnessProviderPreview({...profile,id:'ABC-123'}).providerId)
})
test('rejects legacy credentials, malformed identities and unsafe URL components', () => {
  assert.equal(harnessProviderPreview({...profile,provider:{...profile.provider,mode:'deepseek'}}).reason,'legacy-deepseek')
  for (const baseUrl of ['http://relay.example','https://u:p@relay.example/v1','https://relay.example/v1?key=x','https://relay.example/v1#secret','bad']) {
    assert.equal(harnessProviderPreview({...profile,provider:{...profile.provider,baseUrl}}).status,'unsupported')
  }
  assert.equal(harnessProviderPreview({...profile,id:'../other'}).status,'unsupported')
})
