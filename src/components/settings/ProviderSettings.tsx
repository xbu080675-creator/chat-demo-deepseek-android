import { useState } from 'react'
import { DEFAULT_PROVIDER, normalizeProvider, setProvider, useSettings, type ProviderMode } from '../../services/settings.js'
import { useChatStore } from '../../services/chat/store.js'
import { useUploads } from '../../services/attachments.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import styles from './ProviderSettings.module.css'

export const ProviderSettings = () => {
  const current = useSettings((state) => state.provider)
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const streaming = useChatStore((state) => Object.keys(state.streaming).length > 0 || state.importingHistory)
  const uploading = useUploads((state) => Object.values(state.tasks).some((task) => task.status === 'uploading'))
  const [mode, setMode] = useState(current.mode)
  const [base, setBase] = useState(current.baseUrl)
  const [model, setModel] = useState(current.model)
  const [status, setStatus] = useState('')
  const save = () => {
    if (streaming || uploading) return
    try {
      const next = normalizeProvider({ mode, baseUrl: base, model })
      const changed = next.mode !== current.mode || next.baseUrl !== current.baseUrl
      stopReadAloud()
      setProvider(next)
      setBase(next.baseUrl)
      setModel(next.model)
      setStatus(changed ? (zh ? '服务已切换，请重新输入 API Key' : 'Provider changed. Enter its API key.') : (zh ? '模型已保存' : 'Model saved'))
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)) }
  }
  return (
    <section className={styles.section}>
      <strong>{zh ? 'API 服务与模型' : 'API provider and model'}</strong>
      <label>{zh ? '接口协议' : 'API protocol'}
        <select value={mode} onChange={(e) => {
          const value = e.target.value as ProviderMode
          setMode(value)
          setBase(value === 'deepseek' ? DEFAULT_PROVIDER.baseUrl : value === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com/v1')
          setModel(value === 'deepseek' ? DEFAULT_PROVIDER.model : '')
          setStatus('')
        }}>
          <option value="deepseek">{zh ? 'DeepSeek 官方扩展 API' : 'DeepSeek official extensions'}</option>
          <option value="openai">OpenAI Chat Completions</option>
          <option value="anthropic">Anthropic Messages</option>
        </select>
      </label>
      {mode !== 'deepseek' ? <label>Base URL<input value={base} onChange={(e) => setBase(e.target.value)} type="url" placeholder="https://example.com/v1" autoComplete="off" /></label> : null}
      <label>Model ID<input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model-id" autoComplete="off" /></label>
      <button type="button" disabled={streaming || uploading || !model.trim()} onClick={save}>{zh ? '保存服务与模型' : 'Save provider and model'}</button>
      <small>{status || (zh ? '请填写服务商提供的准确模型 ID。切换地址会清除旧 Key；通用接口目前仅支持纯文本，部分服务不提供模型校验接口。' : 'Use the exact model ID. Changing the endpoint clears its old key. Generic endpoints support text only; some do not implement model verification.')}</small>
    </section>
  )
}
