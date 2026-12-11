import { useMemo, useState } from 'react'
import { DEFAULT_PROVIDER, normalizeProvider, saveApiProfile, activateApiProfile, deleteActiveApiProfile, useSettings, usesSystemKeyVault, reasoningModeFor, searchModeFor, type ProviderMode, type ReasoningMode, type SearchMode } from '../../services/settings.js'
import { canonicalModelBase, discoverModels, modelDiscoveryError, normalizeApiKey } from '../../services/api/modelDiscovery.js'
import { useChatStore } from '../../services/chat/store.js'
import { useUploads } from '../../services/attachments.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { normalizePricing, type TokenPricing } from '../../services/tokenPricing.js'
import { queryKeyQuota, billingError } from '../../services/api/billing.js'
import type { BillingAdapter, KeyQuota } from '../../services/billingAdapter.js'
import styles from './ProviderSettings.module.css'

export const ProviderSettings = () => {
  const profiles = useSettings(state => state.profiles)
  const active = useSettings(state => state.activeProfileId)
  const zh = useSettings(state => state.locale === 'zh-CN')
  const streaming = useChatStore(state => Object.keys(state.streaming).length > 0 || state.importingHistory)
  const uploading = useUploads(state => Object.values(state.tasks).some(task => task.status === 'uploading'))
  const [adding, setAdding] = useState(false)
  const [loadingModels, setLoadingModels] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const disabled = streaming || uploading || loadingModels || savingProfile
  return <section className={styles.section}>
    <strong>{zh ? '连接档案' : 'Connection profiles'}</strong>
    <label>{zh ? '当前 API' : 'Current API'}
      <select disabled={disabled} value={adding ? '' : active} onChange={async e => {
        const selected = e.target.value
        if (selected === '') { setAdding(true); return }
        setSavingProfile(true)
        try { stopReadAloud(); await activateApiProfile(selected); setAdding(false); setProfileError('') }
        catch (error) { setProfileError(error instanceof Error ? error.message : String(error)) }
        finally { setSavingProfile(false) }
      }}>
        {profiles.map(p => <option key={p.id} value={p.id}>{p.name} · {p.provider.model}</option>)}
        <option value="">{zh ? '+ 新建 API 档案' : '+ New API profile'}</option>
      </select>
    </label>
    <small>{zh ? '切换档案会同时切换地址、密钥、模型和价格。生成或上传期间不可切换。' : 'Switches endpoint, key, model and prices together. Switching is disabled during generation or uploads.'}</small>
    <small>{usesSystemKeyVault() ? (zh ? '系统密钥库：Android Keystore · AES-256-GCM 加密保存。应用卸载或系统密钥丢失后需要重新录入。' : 'System vault: Android Keystore · AES-256-GCM at rest. Re-enter keys after uninstall or key loss.') : (zh ? '浏览器版本不提供 Android 系统密钥库。' : 'Android system vault is unavailable in browsers.')}</small>
    <div className="provider-actions"><button type="button" data-action="secondary" disabled={disabled} onClick={()=>setAdding(!adding)}>{adding?(zh?'取消新建':'Cancel'):(zh?'+ 新建档案':'Add profile')}</button>{!adding ? <QuotaCheck key={active} disabled={disabled} zh={zh} /> : null}</div>
    <details className="provider-danger"><summary>{zh?'档案管理':'Manage profile'}</summary>{!adding ? <button type="button" data-action="danger" disabled={disabled} onClick={async () => {
      if (window.confirm(zh ? '删除当前 API 档案及保存的密钥？历史聊天不会删除。' : 'Delete this API profile and its saved key? Chat history will remain.')) {
        setSavingProfile(true)
        try { stopReadAloud(); await deleteActiveApiProfile(); setProfileError('') }
        catch (error) { setProfileError(error instanceof Error ? error.message : String(error)) }
        finally { setSavingProfile(false) }
      }
    }}>{zh ? '删除当前 API 档案' : 'Delete current API profile'}</button> : null}</details>
    {profileError ? <small role="alert">{profileError}</small> : null}
    <ProviderEditor key={active + ':' + adding} adding={adding} profileBusy={savingProfile} onBusy={setLoadingModels} onSaved={() => setAdding(false)} />
  </section>
}

const QuotaCheck = ({ disabled, zh }: { disabled: boolean; zh: boolean }) => {
  const profile = useSettings(state => state.profiles.find(p => p.id === state.activeProfileId))
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ profile: typeof profile; quota: KeyQuota } | null>(null)
  const [error, setError] = useState('')
  if (!profile || profile.provider.billingAdapter !== 'new-api') return null
  const quota = result && result.profile === profile ? result.quota : undefined
  return <>
    <button type="button" disabled={disabled || busy || !profile.apiKey} onClick={async () => {
      setBusy(true); setResult(null); setError('')
      try { setResult({ profile, quota: await queryKeyQuota(profile) }) }
      catch (e) { setError(billingError(e, zh)) }
      finally { setBusy(false) }
    }}>{busy ? (zh ? '正在查询令牌额度…' : 'Querying key quota…') : (zh ? '查询已保存 API 的令牌额度' : 'Query saved API key quota')}</button>
    {quota ? <div role="status">
      <small>{zh ? '令牌剩余额度（不代表账户余额）' : 'Key quota remaining (not account balance)'}: {quota.unlimited ? (zh ? '不限额' : 'Unlimited') : quota.available?.toLocaleString() ?? '—'}{quota.availableUsd !== undefined ? ' · USD ≈ ' + quota.availableUsd.toFixed(6) : ''}</small>
      <small>{zh ? '令牌已用额度' : 'Key quota used'}: {quota.used?.toLocaleString() ?? '—'}{quota.usedUsd !== undefined ? ' · USD ≈ ' + quota.usedUsd.toFixed(6) : ''}</small>
      <small>{zh ? '金额为按当前站点换算参数折算的美元额度，不是充值实付金额。' : 'USD quota equivalent using current site conversion, not actual cash paid.'}</small>
    </div> : null}
    {error ? <small role="status">{error}</small> : null}
  </>
}

type PriceDraft = { currency: string; exchangeRate: string; input: string; output: string; cached: string; cacheWrite: string }
const emptyPrice = (): PriceDraft => ({ currency: 'CNY', exchangeRate: '1', input: '', output: '', cached: '', cacheWrite: '' })
const priceDraft = (p: TokenPricing): PriceDraft => ({ currency: p.currency, exchangeRate: String(p.exchangeRate), input: String(p.input), output: String(p.output), cached: p.cached === undefined ? '' : String(p.cached), cacheWrite: p.cacheWrite === undefined ? '' : String(p.cacheWrite) })
const parsePrice = (d: PriceDraft): TokenPricing | undefined => {
  if (!d.input.trim() && !d.output.trim() && !d.cached.trim() && !d.cacheWrite.trim()) return undefined
  if (!d.input.trim() || !d.output.trim() || (d.currency.trim().toUpperCase() !== 'CNY' && !d.exchangeRate.trim())) throw new Error('Enter input, output and exchange rate / 请填写输入、输出单价及汇率')
  const p = normalizePricing({ currency: d.currency.trim().toUpperCase(), exchangeRate: d.currency.trim().toUpperCase() === 'CNY' ? 1 : Number(d.exchangeRate),
    input: Number(d.input), output: Number(d.output), cached: d.cached.trim() ? Number(d.cached) : undefined,
    cacheWrite: d.cacheWrite.trim() ? Number(d.cacheWrite) : undefined })
  if (!p) throw new Error('Invalid token pricing / Token 价格或汇率不合法')
  return p
}

const ProviderEditor = ({ adding, profileBusy, onBusy, onSaved }: { adding: boolean; profileBusy: boolean; onBusy: (value: boolean) => void; onSaved: () => void }) => {
  const current = useSettings((state) => state.provider)
  const savedKey = useSettings((state) => state.apiKey)
  const cachedIds = useSettings((state) => state.modelIds)
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const streaming = useChatStore((state) => Object.keys(state.streaming).length > 0 || state.importingHistory)
  const uploading = useUploads((state) => Object.values(state.tasks).some((task) => task.status === 'uploading'))
  const activeName = useSettings(state => state.profiles.find(p => p.id === state.activeProfileId)?.name ?? '')
  const [name, setName] = useState(adding ? '' : activeName)
  const [mode, setMode] = useState<ProviderMode>(adding ? 'openai' : current.mode)
  const [base, setBase] = useState(adding ? 'https://api.openai.com/v1' : current.baseUrl)
  const [model, setModel] = useState(adding ? '' : current.model)
  const [reasoningMode, setReasoningMode] = useState<ReasoningMode>(adding ? 'effort' : reasoningModeFor(current))
  const [searchMode, setSearchMode] = useState<SearchMode>(adding ? 'none' : searchModeFor(current))
  const [deliveryMode, setDeliveryMode] = useState<'stream' | 'buffered'>(adding ? 'stream' : current.deliveryMode ?? 'stream')
  const [mathFormatting, setMathFormatting] = useState(adding || current.mathFormatting !== false)
  const [billingAdapter, setBillingAdapter] = useState<BillingAdapter>(adding ? 'none' : current.billingAdapter ?? 'none')
  const [requestUsage, setRequestUsage] = useState(!adding && current.requestUsage === true)
  const [key, setKey] = useState('')
  const [ids, setIds] = useState(adding ? [] : cachedIds)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(!adding && cachedIds.length > 0)
  const sameEndpoint = !adding && mode === current.mode && base.trim().replace(/\/+$/, '') === current.baseUrl
  const disabled = busy || streaming || uploading || profileBusy
  const filtered = useMemo(() => ids.filter(id => id.toLowerCase().includes(query.toLowerCase())), [ids, query])

  const [draftPrices, setDraftPrices] = useState<Record<string, PriceDraft>>(() => adding ? {} :
    Object.fromEntries(Object.entries(current.prices ?? {}).map(([id, p]) => [id, priceDraft(p)])))
  const modelId = model.trim()
  const price = Object.hasOwn(draftPrices, modelId) ? draftPrices[modelId] : emptyPrice()
  const setPrice = (field: keyof PriceDraft, value: string) => setDraftPrices(prev => ({
    ...prev, [modelId]: { ...(Object.hasOwn(prev, modelId) ? prev[modelId] : emptyPrice()), [field]: value }
  }))
  const resetList = () => { setIds([]); setLoaded(false); setQuery(''); setStatus('') }
  const endpoint = () => ({ mode, baseUrl: canonicalModelBase(mode, base) })
  const credential = () => normalizeApiKey(key.trim() || (sameEndpoint ? savedKey ?? '' : ''))

  const load = async () => {
    if (disabled) return
    setBusy(true); onBusy(true); setStatus('')
    try {
      const result = await discoverModels(endpoint(), credential())
      setIds(result); setLoaded(true); setQuery('')
      if (!result.includes(model) && result.length) setModel(result[0])
      setStatus(zh ? `已获取 ${result.length} 个模型` : `Loaded ${result.length} models`)
    } catch (error) {
      setIds([]); setLoaded(false)
      setStatus(modelDiscoveryError(error, zh))
    } finally { setBusy(false); onBusy(false) }
  }

  const save = async () => {
    if (disabled) return
    try {
      const prices = Object.fromEntries(Object.entries(draftPrices).flatMap(([id, draft]) => {
        const p = parsePrice(draft)
        return p && id.trim() ? [[id, p] as const] : []
      }))
      const next = normalizeProvider({ ...endpoint(), model, reasoningMode, searchMode, deliveryMode, requestUsage, mathFormatting, prices, billingAdapter })
      if (billingAdapter === 'openrouter' && next.billingAdapter !== 'openrouter') throw new Error(zh ? 'OpenRouter 适配器仅支持官方域名' : 'OpenRouter adapter requires the official domain')
      const apiKey = credential()
      // A manual ID remains usable for endpoints that do not expose /models.
      if (!loaded && !window.confirm(zh ? '尚未成功获取模型列表。确认手动保存此 API 和模型？' : 'The model list has not been loaded. Save this API and model manually?')) return
      stopReadAloud()
      setBusy(true); onBusy(true)
      await saveApiProfile(name, next, apiKey, loaded ? ids : [], adding)
      onSaved()
      setBase(next.baseUrl); setModel(next.model); setKey('')
      setStatus(zh ? 'API 和模型已保存' : 'API and model saved')
    } catch (error) { setStatus(error instanceof Error ? error.message : modelDiscoveryError(error, zh)) }
    finally { setBusy(false); onBusy(false) }
  }

  return (
    <section className={styles.section}>
      <strong>{adding ? (zh ? '新建 API' : 'New API') : (zh ? '编辑当前 API' : 'Edit current API')}</strong>
      <label>{zh ? '档案名称' : 'Profile name'}<input disabled={disabled} value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={zh ? '例如：我的中转站' : 'e.g. My relay'} /></label>
      <label>{zh ? '接口协议' : 'API protocol'}
        <select disabled={disabled} value={mode} onChange={e => {
          const value = e.target.value as ProviderMode
          setMode(value)
          setReasoningMode(value === 'openai' ? 'effort' : value === 'anthropic' ? 'budget' : 'none')
          setSearchMode('none')
          setDeliveryMode('stream')
          setRequestUsage(false)
          setBillingAdapter('none')
          setBase(value === 'deepseek' ? DEFAULT_PROVIDER.baseUrl : value === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com/v1')
          setModel(value === 'deepseek' ? DEFAULT_PROVIDER.model : '')
          setKey(''); setDraftPrices({}); resetList()
        }}>
          <option value="deepseek">{zh ? 'DeepSeek 官方扩展 API' : 'DeepSeek official extensions'}</option>
          <option value="openai">OpenAI Chat Completions</option>
          <option value="anthropic">Anthropic Messages</option>
        </select>
      </label>
      {mode !== 'deepseek' ? <label>Base URL<input disabled={disabled} value={base} onChange={e => { setBase(e.target.value); setKey(''); setBillingAdapter('none'); setDraftPrices({}); resetList() }} type="url" placeholder="https://example.com/v1" autoComplete="off" /></label> : null}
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
      <details className="provider-fold"><summary>{zh?'费用与账单':'Costs & billing'}</summary>
      {mode !== 'deepseek' ? <>
        <label>{zh ? '服务商账单适配（实验）' : 'Provider billing adapter (experimental)'}
          <select disabled={disabled} value={billingAdapter} onChange={e => setBillingAdapter(e.target.value as BillingAdapter)}>
            <option value="none">{zh ? '关闭，仅本地估算' : 'Off, local estimate only'}</option>
            <option value="new-api">New API / One API compatible</option>
            <option value="openrouter">OpenRouter (openrouter.ai)</option>
          </select>
        </label>
        <small>{zh ? '保存后手动查询才会发送只读请求。仅使用此 API 的同源固定接口及现有密钥，不自动探测其他网站。OpenRouter 仅允许官方域名。' : 'After saving, only manual lookups send read-only requests to fixed same-origin routes using this API key. OpenRouter is restricted to its official domain.'}</small>
      </> : null}
      <strong>{zh ? 'Token 费用估算（当前模型）' : 'Token cost estimate (current model)'}</strong>
      <small>{zh ? '每百万 Token 单价；留空不估算。汇率为 1 单位计费货币兑换人民币金额。各模型独立保存；实际账单以服务商为准。' : 'Prices per million tokens; leave blank to disable. Exchange rate is CNY per billing currency unit. Saved per model; actual bills may differ.'}</small>
      {modelId ? <>
        <label>{zh ? '计费货币 (ISO 代码)' : 'Billing currency (ISO code)'}<input disabled={disabled} maxLength={3} value={price.currency} onChange={e => setPrice('currency', e.target.value.toUpperCase())} placeholder="CNY / USD" /></label>
        <label>{zh ? '汇率（人民币 / 计费货币）' : 'Exchange rate (CNY / currency)'}<input disabled={disabled || price.currency === 'CNY'} type="number" inputMode="decimal" min="0" step="any" value={price.currency === 'CNY' ? '1' : price.exchangeRate} onChange={e => setPrice('exchangeRate', e.target.value)} /></label>
        {([
          ['input', zh ? '输入单价 / 百万 Token' : 'Input price / million'],
          ['output', zh ? '输出单价 / 百万 Token' : 'Output price / million'],
          ['cached', zh ? '缓存命中单价（选填）' : 'Cached input price (optional)'],
          ...(mode === 'openai' ? [] : [['cacheWrite', zh ? '缓存写入单价（选填）' : 'Cache write price (optional)']]),
        ] as [keyof PriceDraft, string][]).map(([field, label]) => <label key={field}>{label}
          <input disabled={disabled} type="number" inputMode="decimal" min="0" step="any" value={price[field]} onChange={e => setPrice(field, e.target.value)} placeholder={zh ? '未设置' : 'Not set'} />
        </label>)}
        <small>{zh ? '不填缓存单价则按普通输入价估算；填写后如果 API 缺少相应 Token 明细，将不显示费用。' : 'Blank cache price uses regular input price. If a cache price is set but corresponding counts are missing, no estimate is shown.'}</small>
      </> : null}
      </details>
      {mode !== 'deepseek' ? <details className="provider-fold"><summary>{zh?'高级协议与模型能力':'Advanced protocol & capabilities'}</summary>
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
      </details> : null}
      <button type="button" data-action="primary" disabled={disabled || !model.trim() || (!key.trim() && !(sameEndpoint && savedKey))} onClick={save}>{zh ? '保存 API 与模型' : 'Save API and model'}</button>
      <small role="status" aria-live="polite">{status || (zh ? '先填写地址和密钥，获取列表后选择模型。切换地址不会自动发送旧密钥；通用接口目前仅支持纯文本；附件、专属语音服务和续写不是通用协议能力。' : 'Enter the URL and key, load the list and select a model. Old keys are not sent to new endpoints; generic APIs currently support text only; attachments, proprietary voice services and prefill are not portable.')}</small>
    </section>
  )
}
