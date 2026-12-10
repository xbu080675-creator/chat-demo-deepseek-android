import { useState } from 'react'
import { DeviceAccessSettings } from './DeviceAccessSettings.js'
import { readHarnessPlatform, type HarnessPlatformInfo } from '../../services/harness/platform.js'
import { useSettings } from '../../services/settings.js'
import { harnessProviderPreview } from '../../services/harness/provider.js'
import styles from './ProviderSettings.module.css'

/** No executable runtime in this build; do not present a working Agent toggle. */
export function HarnessSettings() {
  const zh = useSettings(s => s.locale === 'zh-CN')
  const id = useSettings(s => s.activeProfileId)
  const name = useSettings(s => s.profiles.find(p => p.id === s.activeProfileId)?.name ?? 'Default API')
  const provider = useSettings(s => s.provider)
  const hasKey = useSettings(s => Boolean(s.apiKey?.trim()))
  const [platform, setPlatform] = useState<HarnessPlatformInfo | null>(null)
  const [platformStatus, setPlatformStatus] = useState('')
  const [checking, setChecking] = useState(false)
  const plan = harnessProviderPreview({ id, name, provider })
  return <><section className={styles.section}>
    <strong>Harness · {zh ? '接入预检' : 'Integration preflight'}</strong>
    <small>{zh ? '引擎尚未安装。普通聊天不受影响。本页只在本机计算配置，不联网、不执行工具、不发送密钥。' : 'Engine not installed. Ordinary chat is unchanged. Local configuration preview only; no requests, tools or credential transfer.'}</small>
    {plan.status === 'preview' ? <>
      <small>{zh ? 'API 协议：' : 'API protocol: '}{plan.protocol}</small>
      <small>{zh ? '当前模型：' : 'Model: '}{plan.modelId}</small>
      <small>{hasKey ? (zh ? '本机已有密钥，尚未传递给引擎' : 'Local key present, not passed to engine') : (zh ? '未设置密钥' : 'No local key')}</small>
      <small>{zh ? '配置可映射；工具调用、流式工具参数及中转站实际兼容性未验证。' : 'Configuration maps; actual tool calling, streamed arguments and gateway compatibility are unverified.'}</small>
    </> : <small>{plan.reason === 'legacy-deepseek' ? (zh ? '旧版 DeepSeek 专用聊天协议需单独鉴权验证；官方 API Key 可使用 OpenAI 兼容档案。' : 'Legacy DeepSeek transport requires separate auth validation; official API keys can use an OpenAI-compatible profile.') : (zh ? '当前档案不能安全映射。' : 'Profile cannot be mapped safely.')}</small>}
    <small>{zh ? '运行状态：未安装 · 现实交互默认禁用' : 'Runtime: not installed · Real-world tools disabled'}</small>
    <small>{zh ? '上游候选版本：0.2.3-alpha.4 · Node 24.22.3' : 'Pinned candidate: 0.2.3-alpha.4 · Node 24.22.3'}</small>
    <button type="button" disabled={checking} onClick={async () => {
      setChecking(true); setPlatform(null); setPlatformStatus('')
      try {
        const info = await readHarnessPlatform()
        setPlatform(info)
        if (!info) setPlatformStatus(zh ? '仅支持本版 Android 原生环境诊断' : 'Requires the Android native diagnostic')
      } catch { setPlatformStatus(zh ? '诊断失败' : 'Diagnostic failed') }
      finally { setChecking(false) }
    }}>{checking ? (zh ? '检查中…' : 'Checking…') : (zh ? '检查 Harness 运行环境' : 'Check Harness runtime environment')}</button>
    {platformStatus ? <small role="status">{platformStatus}</small> : null}
    {platform ? <>
      <small>Android SDK {platform.sdkInt} · ABI {platform.abis.join(', ')}</small>
      {typeof platform.availableBytes === 'number' ? <small>{zh ? '应用所在分区可用空间：' : 'Available app-volume space: '}{(platform.availableBytes / 1073741824).toFixed(2)} GiB</small> : null}
      <small>{zh ? '当前 APK 未包含 Node / Harness 运行时，不能执行 Agent。此诊断不代表 ABI 已适配。' : 'This APK does not contain a Node/Harness runtime and cannot execute Agent tasks. ABI support is not certified.'}</small>
    </> : null}
  </section><DeviceAccessSettings zh={zh}/></>
}
