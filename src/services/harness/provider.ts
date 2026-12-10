import type { ApiProfile } from '../settings.js'

/** Verified against upstream da0d9842537f4ce472691d53ad9467eaa5a0b0a8.
 * This is a configuration preview, not an installed runtime or capability probe.
 * Do not put credentials, chat history, pricing or global ambient auth into it.
 */
export const HARNESS_UPSTREAM = 'da0d9842537f4ce472691d53ad9467eaa5a0b0a8'
export type HarnessProtocol = 'openai-completions' | 'anthropic-messages'
type ProfileDescriptor = Pick<ApiProfile, 'id' | 'name' | 'provider'>
type ProviderConfig = {
  displayName: string
  apiKeyEnv: string
  api: HarnessProtocol
  baseURL: string
  models: { id: string; input: ['text'] }[]
}
export type HarnessPreview =
  | { status: 'unsupported'; reason: 'legacy-deepseek' | 'invalid-profile' }
  | { status: 'preview'; providerId: string; modelId: string; protocol: HarnessProtocol; patch: {
    id: 'llm-pi-ai'; config: { providers: Record<string, ProviderConfig> }
  }[] }

/** Route identity is stable across rename/model edits and cannot collide by normalization.
 * Only existing UUID or legacy ASCII IDs are admitted; never derive identity from a secret.
 */
export function harnessProviderPreview(profile: ProfileDescriptor): HarnessPreview {
  const { id, name, provider } = profile
  if (provider.mode === 'deepseek') return { status: 'unsupported', reason: 'legacy-deepseek' }
  if ((provider.mode !== 'openai' && provider.mode !== 'anthropic') ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !provider.model.trim() ||
    provider.model.length > 256 || /[\x00-\x1f\x7f]/.test(provider.model)) {
    return { status: 'unsupported', reason: 'invalid-profile' }
  }
  let url: URL
  try { url = new URL(provider.baseUrl) } catch { return { status: 'unsupported', reason: 'invalid-profile' } }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    return { status: 'unsupported', reason: 'invalid-profile' }
  }
  const encoded = Array.from(id, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
  const providerId = 'chatdemo-' + encoded
  const protocol: HarnessProtocol = provider.mode === 'anthropic' ? 'anthropic-messages' : 'openai-completions'
  const config: ProviderConfig = {
    displayName: name.slice(0, 80), apiKeyEnv: 'CHATDEMO_DSH_' + encoded.toUpperCase(),
    api: protocol, baseURL: url.href.replace(/\/+$/, ''),
    models: [{ id: provider.model, input: ['text'] }],
  }
  return { status: 'preview', providerId, modelId: provider.model, protocol,
    patch: [{ id: 'llm-pi-ai', config: { providers: { [providerId]: config } } }] }
}
