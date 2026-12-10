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
  const plan = harnessProviderPreview({ id, name, provider })
  return <section className={styles.section}>
    <strong>Harness · {zh ? '接入预检' : 'Integration preflight'}</strong>
    <small>{zh ? '引擎尚未安装。普通聊天不受影响。本页只在本机计算配置，不联网、不执行工具、不发送密钥。' : 'Engine not installed. Ordinary chat is unchanged. Local configuration preview only; no requests, tools or credential transfer.'}</small>
    {plan.status === 'preview' ? <>
      <small>{zh ? 'API 协议：' : 'API protocol: '}{plan.protocol}</small>
      <small>{zh ? '当前模型：' : 'Model: '}{plan.modelId}</small>
      <small>{hasKey ? (zh ? '本机已有密钥，尚未传递给引擎' : 'Local key present, not passed to engine') : (zh ? '未设置密钥' : 'No local key')}</small>
      <small>{zh ? '配置可映射；工具调用、流式工具参数及中转站实际兼容性未验证。' : 'Configuration maps; actual tool calling, streamed arguments and gateway compatibility are unverified.'}</small>
    </> : <small>{plan.reason === 'legacy-deepseek' ? (zh ? '旧版 DeepSeek 专用聊天协议需单独鉴权验证；官方 API Key 可使用 OpenAI 兼容档案。' : 'Legacy DeepSeek transport requires separate auth validation; official API keys can use an OpenAI-compatible profile.') : (zh ? '当前档案不能安全映射。' : 'Profile cannot be mapped safely.')}</small>}
    <small>{zh ? '运行状态：未安装 · 现实交互默认禁用' : 'Runtime: not installed · Real-world tools disabled'}</small>
  </section>
}
