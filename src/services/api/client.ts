import { streamHarnessChat } from '../harness/chat.js'
import { safeRequestId } from '../billingAdapter.js'
import { useSettings, reasoningModeFor, searchModeFor } from '../settings.js'
import { nativeChatRequest, type NativeFailure } from './nativeChat.js'
import { translate, type TranslationMessage } from '../../i18n/index.js'
import { resizeUploadImage } from '../../utils/resizeUploadImage.js'
import { readMessageEvent } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
  MessageUsage,
  ReportedTokens,
  TextCitation,
} from './types.js'

/** 构建期 API 地址，默认 https://api.deepseek.com；本地开发支持开发服务器代理 */
export const API_ORIGIN = __API_ORIGIN__
/** Anthropic 兼容接口的前缀 */
const ANTHROPIC_BASE_URL = `${API_ORIGIN}/anthropic/v1`
/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(url, { ...init, redirect: 'error' })
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

// Native chat transport for generic providers; preserve official DeepSeek extensions.
const nativeFailure = (error: NativeFailure, route: string): ApiError => {
  const zh = useSettings.getState().locale === 'zh-CN'
  const details: Record<string, [string, string]> = {
    DNS: ['DNS 域名解析失败', 'DNS lookup failed'],
    TLS: ['TLS 证书或握手失败', 'TLS handshake or certificate failure'],
    TIMEOUT: ['连接或读取超时', 'Connection or read timeout'],
    CONNECT: ['无法连接服务器', 'Connection failed'],
    IO: ['原生网络连接中断', 'Native network connection interrupted'],
    STREAM_CLOSED: ['原生流已关闭', 'Native stream closed'],
    BACKGROUND_START_FAILED: ['无法启动后台生成服务，请返回应用后重试', 'Could not start background generation; return to the app and retry'],
    BACKGROUND_STOPPED: ['系统已停止后台生成服务，已接收内容保留', 'Android stopped the background service; received content is retained'],
    BUFFER_LIMIT: ['后台未读取的回复超过 8 MiB，已停止接收，保留已读取内容', 'Unread background response exceeded 8 MiB; transfer stopped and received content retained'],
    INVALID_URL: ['API 地址不合法', 'Invalid API URL'],
    INVALID_KEY: ['API Key 格式错误', 'Invalid API key'],
    INVALID_BODY: ['请求内容不合法', 'Invalid request body'],
    REQUEST_TOO_LARGE: ['请求内容超过 64 MiB', 'Request exceeds 64 MiB'],
    TOO_MANY_STREAMS: ['同时生成任务过多', 'Too many simultaneous streams'],
    BRIDGE_UNAVAILABLE: ['Android 网络模块未加载', 'Android network module unavailable'],
    HTTP_401: ['服务端拒绝鉴权，请检查 Key 和协议', 'Authentication rejected; check key and protocol'],
    HTTP_403: ['服务端拒绝访问', 'Access forbidden'],
    HTTP_404: ['接口或模型不存在，请检查地址', 'Endpoint or model not found'],
    HTTP_429: ['请求频率或额度受限', 'Rate or quota limited'],
  }
  const info = details[error.code]?.[zh ? 0 : 1] ??
    (error.status && error.status >= 300 && error.status < 400
      ? (zh ? '服务端要求重定向，请填写最终 HTTPS 地址' : 'Redirect refused; enter the final HTTPS URL')
      : (zh ? '服务端拒绝请求，请检查接口协议、模型或权限' : 'Server rejected request; check API protocol, model or permissions'))
  return new ApiError(error.kind, (error.status ? 'HTTP ' + error.status : error.code) + ' · POST ' + route + ' · ' + info, error.status)
}

const genericChatRequest = async (url: string, apiKey: string, anthropic: boolean, body: string, signal: AbortSignal) => {
  const route = anthropic ? '/messages' : '/chat/completions'
  const native = await nativeChatRequest(url, apiKey, anthropic, body, signal, error => nativeFailure(error, route))
  if (native) return native
  return request(url, {
    method: 'POST',
    headers: {
      ...(anthropic ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : { Authorization: 'Bearer ' + apiKey }),
      'Content-Type': 'application/json', Accept: 'text/event-stream, application/json',
    },
    body, signal,
  })
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  'x-api-key': apiKey,
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

export const requireDeepSeekExtensions = () => {
  if (useSettings.getState().provider.mode !== 'deepseek') {
    throw new ApiError('protocol', 'This API does not support DeepSeek-specific file or speech tools')
  }
}

/** 用 GET /models 校验 API Key（不产生费用） */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  const provider = useSettings.getState().provider
  const url = provider.mode === 'deepseek' ? `${API_ORIGIN}/models` : `${provider.baseUrl}/models`
  try {
    await request(url, {
      method: 'GET',
      headers: provider.mode === 'anthropic'
        ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
        : { Authorization: `Bearer ${apiKey}` },
      signal,
    })
  } catch (error) {
    if (provider.mode !== 'deepseek' && error instanceof ApiError &&
        (error.status === 404 || error.status === 405)) return
    throw error
  }
}

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal
): Promise<FileObject> => {
  requireDeepSeekExtensions()
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', purpose === null ? await resizeUploadImage(file, signal) : file)
  const response = await request(`${ANTHROPIC_BASE_URL}/files`, {
    method: 'POST',
    headers: anthropicHeaders(apiKey, true),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (apiKey: string, fileId: string): Promise<void> => {
  requireDeepSeekExtensions()
  await request(`${ANTHROPIC_BASE_URL}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some((block) => block.type === 'image' || block.type === 'document')
  )

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
export async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  conversationId?: string,
  readTool = false,
  workspaceText?: string,
  writeTool=false,
  extensions?: import('../harness/extensions.js').HarnessExtensions
): AsyncGenerator<MessageStreamEvent> {
  const settings = useSettings.getState()
  const provider = settings.provider
  if(extensions&&Object.keys(extensions).length&&!readTool)throw new ApiError('protocol','Extensions require an explicitly enabled workspace')
  if(writeTool&&!readTool)throw new ApiError('protocol','Write tool requires an explicitly enabled workspace')
  if(workspaceText!==undefined&&(!readTool||!workspaceText.trim()||workspaceText.includes('\u0000')||new TextEncoder().encode(workspaceText).length>8192))throw new ApiError('protocol','Invalid selected workspace text')
  if(readTool&&(settings.chatEngine!=='harness'||provider.mode!=='openai'))throw new ApiError('protocol','Read tool requires Harness with OpenAI-compatible SSE')
  if(settings.chatEngine==='harness'){
    const zh=settings.locale==='zh-CN'
    const unsupported=()=>new ApiError('protocol',zh?'Harness 当前仅支持兼容 SSE 协议、已配置的模型推理和 OpenAI 原生搜索；请检查档案设置，不支持附件、续写或 JSON 兼容模式。':'Harness supports compatible SSE, configured reasoning and native OpenAI web search; no attachments, prefill or buffered mode.')
    if((provider.mode!=='openai'&&provider.mode!=='anthropic')||provider.deliveryMode==='buffered'||hasFile(body)||body.messages.at(-1)?.role!=='user')throw unsupported()
    const thinking=body.thinking.type==='enabled',search=body.tools.some(t=>t.type==='deepseek_web_search')
    if(readTool&&(thinking||search))throw new ApiError('protocol',zh?'只读工具测试暂需关闭深度思考和联网搜索。':'Disable reasoning and web search for the read tool test.')
    if(thinking&&reasoningModeFor(provider)==='none'||search&&searchModeFor(provider)!=='openai-web')throw unsupported()
    const messages=plainMessages(body)
    if(messages.at(-1)?.role!=='user')throw unsupported()
    const prompt=JSON.stringify({system:body.system,messages})
    if(new TextEncoder().encode(prompt).length>131072)throw new ApiError('protocol',zh?'Harness 文本上下文过长，请开启新会话。':'Harness text context is too long; start a new chat.')
    try {
      yield* streamHarnessChat({profileId:settings.activeProfileId,baseUrl:provider.baseUrl,mode:provider.mode,model:body.model,prompt,thinking,search,conversationId,readTool,workspaceText,writeTool,extensions},signal,{usage: value=>provider.mode==='anthropic'?normalizeUsage(value):normalizeOpenAIUsage(value),citation:normalizeCitation})
    } catch(error) {
      if(signal.aborted)throw error
      throw new ApiError('stream',error instanceof Error?error.message:String(error))
    }
    return
  }
  if (provider.mode === 'openai') {
    yield* streamOpenAI(apiKey, body, signal)
    return
  }
  const generic = provider.mode === 'anthropic'
  const response = generic
    ? await genericChatRequest(provider.baseUrl + '/messages', apiKey, true, JSON.stringify({
        model: body.model, system: body.system, messages: plainMessages(body), max_tokens: 8192, stream: provider.deliveryMode !== 'buffered',
        ...(body.thinking.type === 'enabled' && reasoningModeFor(provider) === 'budget' ? { thinking: { type: 'enabled', budget_tokens: 1024 } } : {}),
        ...(body.thinking.type === 'enabled' && reasoningModeFor(provider) === 'adaptive' ? { thinking: { type: 'adaptive' } } : {}),
        ...(body.tools.some(tool => tool.type === 'deepseek_web_search') && searchModeFor(provider) === 'anthropic-web'
          ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] } : {}),
      }), signal)
    : await request(ANTHROPIC_BASE_URL + '/messages', {
        method: 'POST',
        headers: { ...anthropicHeaders(apiKey, hasFile(body)), 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ ...body, stream: true }), signal,
      })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (generic && /(?:application\/json|\+json)/i.test(contentType)) {
    yield* playCompleteResponse(response, body, signal, true)
    return
  }
  if (!response.body || !contentType.toLowerCase().includes('text/event-stream')) {
    if (generic) {
      await response.body?.cancel().catch(() => {})
      throw new ApiError('protocol', useSettings.getState().locale === 'zh-CN'
        ? 'POST /messages · 服务端没有返回 SSE 或完整 JSON；可在 API 设置切换兼容模式后手动重试'
        : 'POST /messages · Expected SSE or complete JSON; try compatibility mode manually')
    }
    throw await readErrorResponse(response, 'protocol', '')
  }
  let genericUsage: MessageUsage | undefined
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal, generic)) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data)
    }
    const normalized = generic ? normalizeAnthropicEvent(payload, genericUsage) : payload
    const event = readMessageEvent(normalized)
    if (event?.type === 'message_start') {
      if (!generic && event.message.usage) event.message.usage = { ...event.message.usage, reportedTokens: normalizeUsage(event.message.usage)?.reportedTokens }
      genericUsage = event.message.usage
    }
    if (event?.type === 'message_delta') {
      if (!generic && event.usage) event.usage = { ...event.usage, reportedTokens: normalizeUsage(event.usage, genericUsage)?.reportedTokens }
      genericUsage = event.usage ?? genericUsage
    }
    if (!event) {
      continue
    }
    yield generic && event.type === 'message_start' ? { ...event, deliveryMode: 'stream', gatewayRequestId: safeRequestId(response.headers.get('X-Oneapi-Request-Id') ?? response.headers.get('X-New-Api-Request-Id')) } : event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', useSettings.getState().locale === 'zh-CN' ? '连接在模型结束事件前中断；已接收内容保留。可切换兼容模式后手动重试。' : 'Connection ended before the final event. Received text is kept; try compatibility mode manually.')
}

const plainMessages = (body: CreateMessageRequest) => body.messages.flatMap((message): {role: 'user' | 'assistant'; content: string}[] => {
  if (message.role === 'latest_reminder') return []
  if (message.role === 'user' && Array.isArray(message.content) &&
      message.content.some((block) => block.type !== 'text')) {
    throw new ApiError('protocol', 'Generic endpoints currently require a text-only conversation')
  }
  const content = typeof message.content === 'string' ? message.content :
    message.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('')
  return content.trim() ? [{ role: message.role, content }] : []
})

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

const reportedCount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

const withTotal = (counts: ReportedTokens): ReportedTokens => ({
  ...counts,
  total: counts.total ?? (counts.input !== undefined && counts.output !== undefined
    ? counts.input + counts.output : undefined),
})

// Anthropic-style input_tokens excludes cache reads and writes. Do not
// invent a cache split or an input total when the endpoint omits fields.
const normalizeUsage = (value: unknown, previous?: MessageUsage): MessageUsage | undefined => {
  const data = asRecord(value)
  if (!data) return previous
  const old = previous?.reportedTokens
  const uncached = reportedCount(data.input_tokens) ?? old?.uncached
  const cached = reportedCount(data.cache_read_input_tokens) ?? old?.cached
  const cacheWrite = reportedCount(data.cache_creation_input_tokens) ?? old?.cacheWrite
  const output = reportedCount(data.output_tokens) ?? old?.output
  const input = uncached !== undefined && cached !== undefined && cacheWrite !== undefined
    ? uncached + cached + cacheWrite : undefined
  const counts = withTotal({ input, output, uncached, cached, cacheWrite })
  if (!Object.values(counts).some(v => v !== undefined)) return previous
  return {
    input_tokens: uncached ?? 0,
    output_tokens: output ?? 0,
    cache_creation_input_tokens: cacheWrite ?? 0,
    cache_read_input_tokens: cached ?? 0,
    reportedTokens: counts,
  }
}

// OpenAI-style prompt_tokens includes cached tokens. Never add cache hits
// or reasoning tokens to totals a second time.
const normalizeOpenAIUsage = (value: unknown): MessageUsage | undefined => {
  const data = asRecord(value)
  if (!data) return undefined
  const input = reportedCount(data.prompt_tokens)
  const output = reportedCount(data.completion_tokens)
  const candidate = reportedCount(asRecord(data.prompt_tokens_details)?.cached_tokens)
    ?? reportedCount(data.prompt_cache_hit_tokens)
  const cached = input !== undefined && candidate !== undefined && candidate > input ? undefined : candidate
  const miss = reportedCount(data.prompt_cache_miss_tokens)
  const uncached = miss ?? (input !== undefined && cached !== undefined ? input - cached : undefined)
  const reasoning = reportedCount(asRecord(data.completion_tokens_details)?.reasoning_tokens)
  const counts = withTotal({ input, output, cached, uncached, reasoning, total: reportedCount(data.total_tokens) })
  if (!Object.values(counts).some(v => v !== undefined)) return undefined
  return {
    input_tokens: uncached ?? input ?? 0,
    output_tokens: output ?? 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: cached ?? 0,
    reportedTokens: counts,
  }
}

const normalizeCitation = (value: unknown): TextCitation | null => {
  const outer = asRecord(value)
  const data = asRecord(outer?.url_citation) ?? outer
  if (!data || typeof data.url !== 'string') return null
  try {
    const url = new URL(data.url)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.username || url.password) return null
    return { type: 'web_search_result_location', url: url.href,
      title: typeof data.title === 'string' ? data.title : null,
      cited_text: typeof data.cited_text === 'string' ? data.cited_text : '', encrypted_index: '' }
  } catch { return null }
}

const normalizeAnthropicEvent = (value: unknown, previous?: MessageUsage): unknown => {
  const event = asRecord(value)
  if (!event) return value
  if (event.type === 'message_start') {
    const message = asRecord(event.message)
    if (message) return { ...event, message: { ...message, usage: normalizeUsage(message.usage) } }
  }
  if (event.type === 'message_delta') {
    const delta = asRecord(event.delta)
    if (delta) return { ...event, delta: { ...delta,
      stop_reason: delta.stop_reason === 'stop_sequence' ? 'end_turn' : delta.stop_reason === 'pause_turn' ? 'tool_use' : delta.stop_reason,
    }, usage: normalizeUsage(event.usage, previous) }
  }
  if (event.type === 'content_block_delta') {
    const delta = asRecord(event.delta)
    if (delta?.type === 'citations_delta') {
      const citation = normalizeCitation(delta.citation)
      if (citation) return { ...event, delta: { type: 'citations_delta', citation } }
    }
  }
  return value
}

type OpenAIChunk = {
  id?: string
  model?: string
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null; annotations?: unknown[] }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }
}

async function* streamOpenAI(apiKey: string, body: CreateMessageRequest, signal: AbortSignal): AsyncGenerator<MessageStreamEvent> {
  const provider = useSettings.getState().provider
  const response = await genericChatRequest(provider.baseUrl + '/chat/completions', apiKey, false,
    JSON.stringify({ model: body.model, messages: [
      ...(body.system ? [{ role: 'system', content: body.system }] : []),
      ...plainMessages(body),
    ], stream: provider.deliveryMode !== 'buffered',
      ...(provider.deliveryMode !== 'buffered' && provider.requestUsage ? { stream_options: { include_usage: true } } : {}),
      ...(body.thinking.type === 'enabled' && reasoningModeFor(provider) === 'effort' ? { reasoning_effort: 'medium' } : {}),
      ...(body.thinking.type === 'enabled' && reasoningModeFor(provider) === 'thinking' ? { thinking: { type: 'enabled' } } : {}),
      ...(body.tools.some(tool => tool.type === 'deepseek_web_search') && searchModeFor(provider) === 'openai-web' ? { web_search_options: {} } : {}),
    }), signal)
  if (/(?:application\/json|\+json)/i.test(response.headers.get('Content-Type') ?? '')) {
    yield* playCompleteResponse(response, body, signal, false)
    return
  }
  if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream')) {
    await response.body?.cancel().catch(() => {})
    throw new ApiError('protocol', useSettings.getState().locale === 'zh-CN'
      ? 'POST /chat/completions · 服务端没有返回 SSE 或完整 JSON；可在 API 设置切换兼容模式后手动重试'
      : 'POST /chat/completions · Expected SSE or complete JSON; try compatibility mode manually')
  }
  let started = false
  let nextIndex = 0
  let active: 'text' | 'thinking' | null = null
  let index = 0
  let finished = false
  let reason: 'end_turn' | 'max_tokens' | 'tool_use' | 'refusal' = 'end_turn'
  let usage: import('./types.js').MessageUsage | undefined
  for await (const { data } of readServerSentEvents(response.body, signal, true)) {
    if (data.trim() === '[DONE]') { finished = true; break }
    let chunk: OpenAIChunk
    try {
      const parsed: unknown = JSON.parse(data)
      if (isErrorBody(parsed)) throw new ApiError('stream', parsed.error.message)
      if (!parsed || typeof parsed !== 'object') continue
      chunk = parsed as OpenAIChunk
    } catch (error) {
      if (error instanceof ApiError) throw error
      continue
    }
    if (!started) {
      started = true
      yield { type: 'message_start', deliveryMode: 'stream', gatewayRequestId: safeRequestId(response.headers.get('X-Oneapi-Request-Id') ?? response.headers.get('X-New-Api-Request-Id')), message: { id: chunk.id ?? 'chat', model: chunk.model ?? body.model } }
    }
    if (chunk.usage) usage = normalizeOpenAIUsage(chunk.usage) ?? usage
    const choice = chunk.choices?.[0]
    if (!choice) continue
    const reasoning = choice.delta?.reasoning_content ?? choice.delta?.reasoning
    const content = choice.delta?.content
    for (const part of [{ kind: 'thinking' as const, value: reasoning }, { kind: 'text' as const, value: content }]) {
      if (typeof part.value !== 'string' || !part.value) continue
      if (active !== part.kind) {
        if (active !== null) yield { type: 'content_block_stop', index }
        index = nextIndex++
        active = part.kind
        yield { type: 'content_block_start', index, content_block: active === 'thinking'
          ? { type: 'thinking', thinking: '', signature: '' } : { type: 'text', text: '' } }
      }
      yield { type: 'content_block_delta', index, delta: part.kind === 'thinking'
        ? { type: 'thinking_delta', thinking: part.value } : { type: 'text_delta', text: part.value } }
    }
    // Some search-compatible endpoints provide URL citations as streamed annotations.
    const annotations = choice.delta?.annotations
    if (Array.isArray(annotations)) {
      const citations = annotations.map(normalizeCitation).filter((item): item is TextCitation => item !== null)
      if (citations.length > 0) {
        if (active !== 'text') {
          if (active !== null) yield { type: 'content_block_stop', index }
          index = nextIndex++
          active = 'text'
          yield { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }
        }
        for (const citation of citations) yield { type: 'content_block_delta', index, delta: { type: 'citations_delta', citation } }
      }
    }
    if (choice.finish_reason) {
      finished = true
      reason = choice.finish_reason === 'length' ? 'max_tokens' :
        choice.finish_reason === 'content_filter' ? 'refusal' :
        choice.finish_reason === 'tool_calls' ? 'tool_use' : 'end_turn'
    }
  }
  if (signal.aborted) throw signal.reason
  if (!started || !finished) throw new ApiError('interrupted', useSettings.getState().locale === 'zh-CN' ? 'SSE 在结束前断开；已接收内容保留。可切换兼容模式后手动重试。' : 'SSE ended before completion. Received text is kept; try compatibility mode manually.')
  if (active !== null) yield { type: 'content_block_stop', index }
  yield { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage }
  yield { type: 'message_stop' }
}

/** JSON compatibility path: never issue a second request. Playback is local, not model timing. */
async function* playCompleteResponse(response: Response, body: CreateMessageRequest, signal: AbortSignal, anthropic: boolean): AsyncGenerator<MessageStreamEvent> {
  const reader = response.body?.getReader()
  if (!reader) throw new ApiError('protocol', 'Missing JSON body')
  const decoder = new TextDecoder()
  const parts: string[] = []
  let bytes = 0
  try {
    while (true) {
      if (signal.aborted) throw signal.reason
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > 16 * 1024 * 1024) throw new ApiError('protocol', 'JSON response exceeds 16 MiB')
      parts.push(decoder.decode(chunk.value, { stream: true }))
    }
    parts.push(decoder.decode())
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  if (signal.aborted) throw signal.reason
  let parsed: unknown
  try { parsed = JSON.parse(parts.join('')) } catch { throw new ApiError('protocol', 'Invalid or incomplete JSON response') }
  if (isErrorBody(parsed)) throw new ApiError('stream', parsed.error.message)
  const root = asRecord(parsed)
  if (!root) throw new ApiError('protocol', 'Invalid JSON response')
  const choice = Array.isArray(root.choices) ? asRecord(root.choices[0]) : null
  const msg = anthropic ? root : asRecord(choice?.message)
  if (!msg) throw new ApiError('protocol', 'Missing complete message')
  const blocks: { kind: 'text' | 'thinking'; value: string; citations: TextCitation[] }[] = []
  const add = (kind: 'text' | 'thinking', value: unknown, annotations?: unknown) => {
    if (typeof value !== 'string' || !value) return
    const citations = Array.isArray(annotations) ? annotations.map(normalizeCitation).filter((item): item is TextCitation => item !== null) : []
    blocks.push({ kind, value, citations })
  }
  if (anthropic) {
    if (Array.isArray(msg.content)) for (const raw of msg.content) {
      const block = asRecord(raw)
      if (block?.type === 'text') add('text', block.text, block.citations)
      if (block?.type === 'thinking') add('thinking', block.thinking)
    }
  } else {
    add('thinking', msg.reasoning_content ?? msg.reasoning)
    add('text', msg.content, msg.annotations)
  }
  const stop = anthropic ? root.stop_reason : choice?.finish_reason
  const reason = stop === 'length' || stop === 'max_tokens' ? 'max_tokens' :
    stop === 'content_filter' || stop === 'refusal' ? 'refusal' :
    stop === 'tool_calls' || stop === 'tool_use' || stop === 'pause_turn' ? 'tool_use' : 'end_turn'
  if (!blocks.length && reason === 'end_turn') throw new ApiError('protocol', 'Complete response contains no supported text')
  const usage = anthropic ? normalizeUsage(root.usage) : normalizeOpenAIUsage(root.usage)
  yield { type: 'message_start', deliveryMode: 'buffered', gatewayRequestId: safeRequestId(response.headers.get('X-Oneapi-Request-Id') ?? response.headers.get('X-New-Api-Request-Id')), message: {
    id: typeof root.id === 'string' ? root.id : 'buffered',
    model: typeof root.model === 'string' ? root.model : body.model,
  } }
  // The response is already complete. Commit it without artificial network
  // delays; the presentation layer owns animation, skip and playback timing.
  for (let index = 0; index < blocks.length; index++) {
    if (signal.aborted) throw signal.reason
    const block = blocks[index]
    yield { type: 'content_block_start', index, content_block: block.kind === 'thinking'
      ? { type: 'thinking', thinking: block.value, signature: '' } : { type: 'text', text: block.value } }
    for (const citation of block.citations) yield { type: 'content_block_delta', index, delta: { type: 'citations_delta', citation } }
    yield { type: 'content_block_stop', index }
  }
  if (signal.aborted) throw signal.reason
  yield { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage }
  yield { type: 'message_stop' }
}
