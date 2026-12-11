import { useEffect, useState } from 'react'
import { DeviceAccessSettings } from './DeviceAccessSettings.js'
import { readHarnessPlatform, startHarnessCheck, cancelHarnessCheck, startHarnessText, type HarnessPlatformInfo } from '../../services/harness/platform.js'
import { useChatStore } from '../../services/chat/store.js'
import { useUploads } from '../../services/attachments.js'
import { useSettings } from '../../services/settings.js'
import { harnessProviderPreview } from '../../services/harness/provider.js'
import styles from './ProviderSettings.module.css'

/** Complete packaged engine with fixed SDK validation; real tools remain disabled. */
export function HarnessSettings() {
  const zh = useSettings(s => s.locale === 'zh-CN')
  const id = useSettings(s => s.activeProfileId)
  const name = useSettings(s => s.profiles.find(p => p.id === s.activeProfileId)?.name ?? 'Default API')
  const provider = useSettings(s => s.provider)
  const hasKey = useSettings(s => Boolean(s.apiKey?.trim()))
  const [platform, setPlatform] = useState<HarnessPlatformInfo | null>(null)
  const [platformStatus, setPlatformStatus] = useState('')
  const [checking, setChecking] = useState(false)
  const [prompt, setPrompt] = useState('')
  const protectedVault = useSettings(s => s.vaultState === 'protected')
  const credentialBusy = useSettings(s => s.credentialBusy)
  const streaming = useChatStore(s => Object.keys(s.streaming).length > 0 || s.importingHistory)
  const uploading = useUploads(s => Object.values(s.tasks).some(t => t.status === 'uploading'))
  const plan = harnessProviderPreview({ id, name, provider })
  useEffect(() => {
    let active = true
    const poll = async () => {
      try {
        const info = await readHarnessPlatform()
        if (active && info) setPlatform(info)
      } catch { /* explicit check surfaces diagnostic failures */ }
    }
    void poll()
    const interval = window.setInterval(() => { void poll() }, 1000)
    return () => { active = false; window.clearInterval(interval) }
  }, [])
  const stages: Record<string, [string, string]> = {
    'not-packaged': ['未打包或设备不支持', 'Not bundled / unsupported'],
    idle: ['等待初始化', 'Waiting for initialization'],
    verifying: ['验证运行时清单', 'Verifying runtime manifest'],
    installing: ['安装完整运行时', 'Installing complete runtime'],
    'copying-links': ['复制兼容文件（替代硬链接）', 'Materializing hardlink copies'],
    'creating-links': ['创建符号链接', 'Creating symbolic links'],
    starting: ['启动 PRoot 与 Node', 'Starting PRoot and Node'],
    'sdk-smoke': ['运行真实 SDK 双协议自测', 'Running real SDK two-protocol smoke'],
    'smoke-passed': ['双协议自测通过', 'Both protocol checks passed'],
    error: ['运行时检查失败', 'Runtime check failed'],
    cancelled: ['已取消', 'Cancelled'],
  }
  const stage = platform?.runtimeState
  const byteProgress = stage === 'installing' || stage === 'copying-links'
  const stageLabel = stage ? stages[stage]?.[zh ? 0 : 1] ?? stage : (zh ? '读取中' : 'Reading')
  return <><section className={styles.section}>
    <strong>Harness · {zh ? '接入预检' : 'Integration preflight'}</strong>
    <small>{zh ? '整包引擎独立于普通聊天；通过自测后可使用已保存 API 发起受限真实文本请求，不向引擎传递真实密钥。' : 'The full engine is independent of chat. After the local smoke, a restricted text request uses the saved API via the native credential relay.'}</small>
    {plan.status === 'preview' ? <>
      <small>{zh ? 'API 协议：' : 'API protocol: '}{plan.protocol}</small>
      <small>{zh ? '当前模型：' : 'Model: '}{plan.modelId}</small>
      <small>{hasKey ? (zh ? '本机已有密钥，真实密钥由原生层保管' : 'Saved key stays with native credential relay') : (zh ? '未设置密钥' : 'No local key')}</small>
      <small>{zh ? '配置可映射；工具调用、流式工具参数及中转站实际兼容性未验证。' : 'Configuration maps; actual tool calling, streamed arguments and gateway compatibility are unverified.'}</small>
    </> : <small>{plan.reason === 'legacy-deepseek' ? (zh ? '旧版 DeepSeek 专用聊天协议需单独鉴权验证；官方 API Key 可使用 OpenAI 兼容档案。' : 'Legacy DeepSeek transport requires separate auth validation; official API keys can use an OpenAI-compatible profile.') : (zh ? '当前档案不能安全映射。' : 'Profile cannot be mapped safely.')}</small>}
    <small>{zh ? '运行状态：' : 'Runtime: '}{stageLabel} · {zh ? '现实交互禁用' : 'Real-world tools disabled'}</small>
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
      {platform.bundled ? <>
        {platform.busy ? <>
          <progress value={byteProgress && platform.totalBytes ? platform.completedBytes ?? 0 : undefined} max={byteProgress && platform.totalBytes ? platform.totalBytes : undefined}/>
          <small>{stageLabel}{byteProgress && platform.totalBytes ? ' · '+Math.floor((platform.completedBytes ?? 0)*100/platform.totalBytes)+'%' : ''}</small>
          <button type="button" onClick={async () => {
            try { setPlatform(await cancelHarnessCheck()) }
            catch { setPlatformStatus(zh ? '取消失败' : 'Cancel failed') }
          }}>{zh ? '取消运行时检查' : 'Cancel runtime check'}</button>
        </> : <button type="button" disabled={checking || platform.realBusy} onClick={async () => {
          setChecking(true); setPlatformStatus('')
          try { setPlatform(await startHarnessCheck()) }
          catch { setPlatformStatus(zh ? '无法开始运行时检查' : 'Unable to start runtime check') }
          finally { setChecking(false) }
        }}>{zh ? '安装并启动完整 Harness 自测' : 'Install and start full Harness self-test'}</button>}
        {platform.detail ? <small role="status" style={{overflowWrap: "anywhere", userSelect: "text"}}>{platform.detail}</small> : null}
        <small>{zh ? '本地自测只验证 SDK 运行，真实 API 需单独测试；工具、MCP 和完整 Agent 界面尚未开放。' : 'Local smoke proves SDK execution only; real API needs a separate test. Tools, MCP and full Agent UI remain disabled.'}</small>
        <strong>{zh ? 'Harness · 真实文本请求（实验）' : 'Harness · Real text request (experimental)'}</strong>
        <small>{zh ? '单轮、最多一次模型请求、仅 SSE 接口。可能计费，不自动重发；完成后显示 SDK 最终回答，不是实时逐字显示。每次重新启动 APP 先运行本地自测。' : 'One turn, at most one model request, SSE only. May incur charges; no automatic resend. Shows final SDK answer, not live token streaming. Run the local smoke after app restart.'}</small>
        <textarea rows={3} maxLength={8192} value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={platform.realBusy || checking} placeholder={zh ? '输入测试问题' : 'Enter a test prompt'} />
        {platform.realBusy ? <button type="button" onClick={async()=>{
          try { setPlatform(await cancelHarnessCheck()) } catch { setPlatformStatus(zh?'停止失败':'Stop failed') }
        }}>{zh?'停止真实请求':'Stop real request'}</button> :
          <button type="button" disabled={!platform.realReady || !protectedVault || credentialBusy || streaming || uploading || checking || !hasKey || plan.status!=='preview' || !prompt.trim()} onClick={async()=>{
            if(provider.mode!=='openai' && provider.mode!=='anthropic') return
            if(!window.confirm(zh?'使用当前 API 与模型发起一次可能计费的真实 Harness 请求？':'Send a potentially billable Harness request with the current API and model?'))return
            setChecking(true);setPlatformStatus('')
            try {
              const info=await startHarnessText({profileId:id,mode:provider.mode,baseUrl:provider.baseUrl,model:provider.model,prompt})
              if(info)setPlatform(info);else setPlatformStatus(zh?'原生请求桥未加载':'Native request bridge unavailable')
            } catch { setPlatformStatus(zh?'无法启动真实请求；请检查当前档案和运行时':'Unable to start request; check profile and runtime') }
            finally { setChecking(false) }
          }}>{zh?'发送真实 Harness 请求':'Send real Harness request'}</button>}
        {platform.realState && platform.realState!=='idle' ? <small role="status">{zh?'真实请求状态：':'Request state: '}{platform.realState}</small> : null}
        {platform.realDetail ? <small role="status" style={{overflowWrap:'anywhere',userSelect:'text'}}>{platform.realDetail}</small> : null}
        {platform.realResponse ? <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',userSelect:'text'}}>{platform.realResponse}</pre> : null}
      </> : <small>{zh ? '此 APK 未打包运行时，或设备不支持 ARM64 / Android 8+。' : 'Runtime not bundled, or device lacks ARM64 / Android 8+ support.'}</small>}
    </> : null}
  </section><DeviceAccessSettings zh={zh}/></>
}
