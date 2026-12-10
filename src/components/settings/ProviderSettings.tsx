import { useMemo, useState } from 'react'
import { DEFAULT_PROVIDER, normalizeProvider, setApiKey, setModelIds, setProvider, useSettings, reasoningModeFor, searchModeFor, type ProviderMode, type ReasoningMode, type SearchMode } from '../../services/settings.js'
import { canonicalModelBase, discoverModels, modelDiscoveryError, normalizeApiKey } from '../../services/api/modelDiscovery.js'
import { useChatStore } from '../../services/chat/store.js'
import { useUploads } from '../../services/attachments.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import styles from './ProviderSettings.module.css'

export const ProviderSettings = () => {
  const current = useSettings((state) => state.provider)
  const savedKey = useSettings((state) => state.apiKey)
  const cachedIds = useSettings((state) => state.modelIds)
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const streaming = useChatStore((state) => Object.keys(state.streaming).length > 0 || state.importingHistory)
  const uploading = useUploads((state) => Object.values(state.tasks).some((task) => task.status === 'uploading'))
  const [mode, setMode] = useState(current.mode)
  const [base, setBase] = useState(current.baseUrl)
  const [model, setModel] = useState(current.model)
  const [reasoningMode, setReasoningMode] = useState(reasoningModeFor(current))
  const [searchMode, setSearchMode] = useState(searchModeFor(current))
  const [deliveryMode, setDeliveryMode] = useState<'stream' | 'buffered'>(current.deliveryMode ?? 'stream')
  const [mathFormatting, setMathFormatting] = useState(current.mathFormatting !== false)
  const [requestUsage, setRequestUsage] = useState(current.requestUsage === true)
  const [key, setKey] = useState('')
  const [ids, setIds] = useState(cachedIds)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(cachedIds.length > 0)
  const sameEndpoint = mode === current.mode && base.trim().replace(/\/+$/, '') === current.baseUrl
  const disabled = busy || streaming || uploading
  const filtered = useMemo(() => ids.filter(id => id.toLowerCase().includes(query.toLowerCase())), [ids, query])

  const resetList = () => { setIds([]); setLoaded(false); setQuery(''); setStatus('') }
  const endpoint = () => ({ mode, baseUrl: canonicalModelBase(mode, base) })
  const credential = () => normalizeApiKey(key.trim() || (sameEndpoint ? savedKey ?? '' : ''))

  const load = async () => {
    if (disabled) return
    setBusy(true); setStatus('')
    try {
      const result = await discoverModels(endpoint(), credential())
      setIds(result); setLoaded(true); setQuery('')
      if (!result.includes(model) && result.length) setModel(result[0])
      setStatus(zh ? `已获取 ${result.length} 个模型` : `Loaded ${result.length} models`)
    } catch (error) {
      setIds([]); setLoaded(false)
      setStatus(modelDiscoveryError(error, zh))
    } finally { setBusy(false) }
  }

  const save = () => {
    if (disabled) return
    try {
      const next = normalizeProvider({ ...endpoint(), model, reasoningMode, searchMode, deliveryMode, requestUsage, mathFormatting })
      const apiKey = credential()
      // A manual ID remains usable for endpoints that do not expose /models.
      if (!loaded && !window.confirm(zh ? '尚未成功获取模型列表。确认手动保存此 API 和模型？' : 'The model list has not been loaded. Save this API and model manually?')) return
      stopReadAloud()
      setProvider(next)
      setApiKey(apiKey)
      setModelIds(loaded ? ids : [])
      setBase(next.baseUrl); setModel(next.model); setKey('')
      setStatus(zh ? 'API 和模型已保存' : 'API and model saved')
    } catch (error) { setStatus(modelDiscoveryError(error, zh)) }
  }

  return (
    <section className={styles.section}>
      <strong>{zh ? 'API 服务与模型' : 'API provider and model'}</strong>
      <label>{zh ? '接口协议' : 'API protocol'}
        <select disabled={disabled} value={mode} onChange={e => {
          const value = e.target.value as ProviderMode
          setMode(value)
          setReasoningMode(value === 'openai' ? 'effort' : value === 'anthropic' ? 'budget' : 'none')
          setSearchMode('none')
          setDeliveryMode('stream')
          setRequestUsage(false)
          setBase(value === 'deepseek' ? DEFAULT_PROVIDER.baseUrl : value === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com/v1')
          setModel(value === 'deepseek' ? DEFAULT_PROVIDER.model : '')
          setKey(''); resetList()
        }}>
          <option value="deepseek">{zh ? 'DeepSeek 官方扩展 API' : 'DeepSeek official extensions'}</option>
          <option value="openai">OpenAI Chat Completions</option>
          <option value="anthropic">Anthropic Messages</option>
        </select>
      </label>
      {mode !== 'deepseek' ? <label>Base URL<input disabled={disabled} value={base} onChange={e => { setBase(e.target.value); setKey(''); resetList() }} type="url" placeholder="https://example.com/v1" autoComplete="off" /></label> : null}
      <label>API Key<input disabled={disabled} type="password" value={key} onChange={e => { setKey(e.target.value); resetList() }} autoComplete="off" spellCheck={false} placeholder={sameEndpoint && savedKey ? (zh ? '已保存，留空使用现有密钥' : 'Saved; leave blank to reuse') : (zh ? '请输入 API Key' : 'Enter API key')} /></label>
      <button type="button" disabled={disabled || (!key.trim() && !(sameEndpoint && savedKey))} onClick={() => void load()}>{busy ? (zh ? '正在获取模型…' : 'Loading models…') : (zh ? '获取模型列表' : 'Load models')}</button>
      {ids.length > 0 ? <>
        <label>{zh ? '搜索模型' : 'Search models'}<input disabled={disabled} value={query} onChange={e => setQuery(e.target.value)} placeholder={zh ? '输入模型名称筛选' : 'Filter by model name'} /></label>
        <label>{zh ? `选择模型（${filtered.length}/${ids.length}）` : `Select model (${filtered.length}/${ids.length})`}
          <select disabled={disabled} value={filtered.includes(model) ? model : ''} onChange={e => { if (e.target.value) setModel(e.target.value) }}>
            <option value="">{zh ? '请选择' : 'Select a model'}</option>
            {filtered.slice(0,500).map(id => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        {filtered.length > 500 ? <small>{zh ? '仅显示前 500 项，请搜索缩小范围' : 'First 500 shown; search to narrow down'}</small> : null}
      </> : null}
      <label>Model ID<input disabled={disabled} value={model} onChange={e => setModel(e.target.value)} placeholder={zh ? '从列表选择或手动输入' : 'Select or enter manually'} autoComplete="off" /></label>
      {mode !== 'deepseek' ? <>
        <label>{zh ? '回复传输模式' : 'Response delivery'}
          <select disabled={disabled} value={deliveryMode} onChange={e => setDeliveryMode(e.target.value === 'buffered' ? 'buffered' : 'stream')}>
            <option value="stream">{zh ? '真实流式（SSE）' : 'Live streaming (SSE)'}</option>
            <option value="buffered">{zh ? '兼容模式（完整接收后本地逐步显示）' : 'Compatibility (receive all, then local playback)'}</option>
          </select>
        </label>
        <small>{zh ? '兼容模式不是实时生成。真实流式若收到完整 JSON，将直接本地播放；断流或接口拒绝时不会自动重发，以免重复计费。' : 'Compatibility mode is not live generation. A complete JSON response in streaming mode is played locally. Failed requests are never automatically resent.'}</small>
        {mode === 'openai' && deliveryMode === 'stream' ? (
          <label>{zh ? '请求流式 Token 统计' : 'Request streaming token usage'}
            <select disabled={disabled} value={requestUsage ? 'on' : 'off'} onChange={e => setRequestUsage(e.target.value === 'on')}>
              <option value="off">{zh ? '关闭（兼容旧中转站）' : 'Off (legacy proxy compatibility)'}</option>
              <option value="on">stream_options.include_usage</option>
            </select>
            <small>{zh ? '仅在中转站支持时开启。关闭也会读取服务端主动返回的用量；不支持此参数时可关闭后手动重试。' : 'Enable only for supported endpoints. Unsolicited usage is still read when off. Disable and retry manually if rejected.'}</small>
          </label>
        ) : null}
        <label>{zh ? '数学公式排版' : 'Mathematical formatting'}
          <select disabled={disabled} value={mathFormatting ? 'on' : 'off'} onChange={e => setMathFormatting(e.target.value === 'on')}>
            <option value="on">{zh ? '优先标准 LaTeX（推荐）' : 'Prefer standard LaTeX (recommended)'}</option>
            <option value="off">{zh ? '不添加排版提示' : 'Do not add formatting guidance'}</option>
          </select>
          <small>{zh ? '向模型发送数学排版偏好，不改写已生成的内容。模型可能不遵循提示。' : 'Sends a formatting preference to the model; does not rewrite generated content. The model may not follow it.'}</small>
        </label>
        <label>{zh ? '深度思考协议' : 'Reasoning protocol'}
          <select disabled={disabled} value={reasoningMode} onChange={e => setReasoningMode(e.target.value as ReasoningMode)}>
            <option value="none">{zh ? '不发送思考参数' : 'No reasoning parameter'}</option>
            {mode === 'openai' ? <>
              <option value="effort">reasoning_effort: medium</option>
              <option value="thinking">thinking: enabled</option>
            </> : <>
              <option value="budget">thinking: enabled (1024 tokens)</option>
              <option value="adaptive">thinking: adaptive</option>
            </>}
          </select>
        </label>
        <label>{zh ? '联网搜索协议' : 'Web search protocol'}
          <select disabled={disabled} value={searchMode} onChange={e => setSearchMode(e.target.value as SearchMode)}>
            <option value="none">{zh ? '未配置 / 服务不支持' : 'Not configured / unsupported'}</option>
            {mode === 'openai' ? <option value="openai-web">web_search_options</option> : <option value="anthropic-web">web_search_20250305</option>}
          </select>
        </label>
        <small>{zh ? '仅在聊天按钮开启时发送对应参数；需中转站及模型实际支持，不支持会返回接口错误。搜索不是客户端本地搜索。' : 'Parameters are sent only when enabled in chat. The provider and model must support them; search is server-side.'}</small>
      </> : null}
      <button type="button" disabled={disabled || !model.trim() || (!key.trim() && !(sameEndpoint && savedKey))} onClick={save}>{zh ? '保存 API 与模型' : 'Save API and model'}</button>
      <small role="status" aria-live="polite">{status || (zh ? '先填写地址和密钥，获取列表后选择模型。切换地址不会自动发送旧密钥；通用接口目前仅支持纯文本；附件、专属语音服务和续写不是通用协议能力。' : 'Enter the URL and key, load the list and select a model. Old keys are not sent to new endpoints; generic APIs currently support text only; attachments, proprietary voice services and prefill are not portable.')}</small>
    </section>
  )
}
