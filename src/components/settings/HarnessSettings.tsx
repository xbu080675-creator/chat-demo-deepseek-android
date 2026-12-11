import { useEffect, useState } from 'react'
import { readHarnessPlatform, startHarnessCheck, cancelHarnessCheck, startProviderCheck, startAcceptanceCheck, type HarnessPlatformInfo } from '../../services/harness/platform.js'
import { useChatStore } from '../../services/chat/store.js'
import { useSettings, setChatEngine } from '../../services/settings.js'
import { harnessProviderPreview } from '../../services/harness/provider.js'
import styles from './ProviderSettings.module.css'

/** Runtime diagnostics and current capability boundaries. */
export function HarnessSettings() {
  const zh = useSettings(s => s.locale === 'zh-CN')
  const id = useSettings(s => s.activeProfileId)
  const name = useSettings(s => s.profiles.find(p => p.id === s.activeProfileId)?.name ?? 'Default API')
  const provider = useSettings(s => s.provider)
  const hasKey = useSettings(s => Boolean(s.apiKey?.trim()))
  const chatEngine = useSettings(s=>s.chatEngine)
  const streaming = useChatStore(s=>Object.keys(s.streaming).length>0||s.importingHistory)
  const [probeProfile, setProbeProfile] = useState('')
  const profileIdentity = JSON.stringify([id, provider.baseUrl, provider.mode, provider.model])
  const [platform, setPlatform] = useState<HarnessPlatformInfo | null>(null)
  const [platformStatus, setPlatformStatus] = useState('')
  const [checking, setChecking] = useState(false)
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
    'chat-running': ['Harness 正在生成', 'Harness generating'],
    'provider-probe': ['正在测试真实 API', 'Testing real API'],
    'acceptance-check': ['运行完整离线验收', 'Running offline acceptance'],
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
    <small>{zh ? '引擎与 APP 独立更新。已安装的同版本运行时会自动复用，必要时仅执行本地自测；真实 API 测试仍须手动确认。' : 'The engine updates independently of the app. Existing matching installations are reused, with an offline check only when necessary. Real API testing remains explicit.'}</small>
    {plan.status === 'preview' ? <>
      <small>{zh ? 'API 协议：' : 'API protocol: '}{plan.protocol}</small>
      <small>{zh ? '当前模型：' : 'Model: '}{plan.modelId}</small>
      <small>{hasKey ? (zh ? '系统密钥库已有密钥；真实 API 测试由 Android 原生 HTTPS 代理鉴权' : 'Key in system vault; native HTTPS relay handles real API authentication') : (zh ? '未设置密钥' : 'No local key')}</small>
      <small>{zh ? '配置可映射；工具调用、流式工具参数及中转站实际兼容性未验证。' : 'Configuration maps; actual tool calling, streamed arguments and gateway compatibility are unverified.'}</small>
    </> : <small>{plan.reason === 'legacy-deepseek' ? (zh ? '旧版 DeepSeek 专用聊天协议需单独鉴权验证；官方 API Key 可使用 OpenAI 兼容档案。' : 'Legacy DeepSeek transport requires separate auth validation; official API keys can use an OpenAI-compatible profile.') : (zh ? '当前档案不能安全映射。' : 'Profile cannot be mapped safely.')}</small>}
    <label>{zh ? '聊天执行引擎' : 'Chat engine'}{' '}
      <select value={chatEngine} disabled={streaming || platform?.busy} onChange={e=>{
        const engine=e.target.value
        if(engine==='direct'||engine==='harness')setChatEngine(engine)
      }}>
        <option value="direct">{zh?'普通聊天（直接 API）':'Direct API chat'}</option>
        <option value="harness" disabled={plan.status!=='preview'||!hasKey||stage!=='smoke-passed'}>{zh?'Harness Agent（受限工具）':'Harness Agent (limited tools)'}</option>
      </select>
    </label>
    <small>{zh?'Harness 使用真实 SDK。受限工具支持本地多文件、生成与编辑、Skills、MCP、知识库、联网检索及用户采集的设备信息；每次审批，4或8次预算。Shell 需要设备离线预检；不自动回退普通聊天。':'Harness uses the real SDK. Bounded tools include documents, output editing, Skills, MCP, knowledge retrieval, web research and user-collected device diagnostics; every call approved, 4 or 8 call budget. Shell requires device preflight. No automatic fallback.'}</small>
    <small>{zh ? '运行状态：' : 'Runtime: '}{stageLabel} · {zh?'设备诊断须独立授权':'Device diagnostics require separate authorization'}</small>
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
      <small>{zh?'Shell 离线预检：':'Shell offline preflight: '}{platform.shellCheck==='verified'?(zh?'固定命令执行及只读写入拒绝通过（非完整隔离）':'Fixed command executed; write denied (not full isolation)'):platform.shellCheck==='unsafe'?(zh?'检测到写入未被阻止，已禁用':'Write not blocked; disabled'):platform.shellCheck==='unavailable'?(zh?'沙箱不可用，已禁用':'Sandbox unavailable; disabled'):(zh?'尚未验证':'Not verified')}</small>
      {platform.shellDiagnostic&&platform.shellDiagnostic!=='not-tested'&&platform.shellCheck!=='verified'?<small style={{userSelect:'text',overflowWrap:'anywhere'}}>{zh?'预检诊断：':'Preflight diagnostic: '}{platform.shellDiagnostic}</small>:null}
      <small>Android SDK {platform.sdkInt} · ABI {platform.abis.join(', ')}</small>
      {typeof platform.availableBytes === 'number' ? <small>{zh ? '应用所在分区可用空间：' : 'Available app-volume space: '}{(platform.availableBytes / 1073741824).toFixed(2)} GiB</small> : null}
      {platform.bundled ? <>
        {platform.installedRuntime ? <small>{zh ? '完整运行时已安装 · 本次更新复用本机环境' : 'Runtime installed · local environment reused'}</small> : null}
        {platform.busy ? <>
          <progress value={byteProgress && platform.totalBytes ? platform.completedBytes ?? 0 : undefined} max={byteProgress && platform.totalBytes ? platform.totalBytes : undefined}/>
          <small>{stageLabel}{byteProgress && platform.totalBytes ? ' · '+Math.floor((platform.completedBytes ?? 0)*100/platform.totalBytes)+'%' : ''}</small>
          <button type="button" onClick={async () => {
            try { setPlatform(await cancelHarnessCheck()) }
            catch { setPlatformStatus(zh ? '取消失败' : 'Cancel failed') }
          }}>{zh ? '取消运行时检查' : 'Cancel runtime check'}</button>
        </> : <button type="button" disabled={checking || streaming} onClick={async () => {
          setChecking(true); setPlatformStatus('')
          try { setPlatform(await startHarnessCheck()) }
          catch { setPlatformStatus(zh ? '无法开始运行时检查' : 'Unable to start runtime check') }
          finally { setChecking(false) }
        }}>{platform.installedRuntime ? (zh ? '重新执行本地自测（不重装）' : 'Rerun offline check (no reinstall)') : (zh ? '首次安装并启动 Harness' : 'Install and start Harness')}</button>}
        {stage==='smoke-passed'&&!platform.busy?<button type="button" disabled={checking||streaming} onClick={async()=>{
          setChecking(true);setPlatformStatus('')
          try{const info=await startAcceptanceCheck();setPlatform(info);if(!info)setPlatformStatus(zh?'离线验收接口不可用':'Offline acceptance unavailable')}
          catch{setPlatformStatus(zh?'无法启动离线验收':'Could not start offline acceptance')}
          finally{setChecking(false)}
        }}>{zh?'运行完整离线验收（不计费、不重装）':'Run full offline acceptance (no API charges or reinstall)'}</button>:null}
        {platform.acceptanceStatus&&platform.acceptanceStatus!=='not-tested'?<>
          <small role="status">{zh?'本次离线验收：':'Offline acceptance: '}{({running:zh?'进行中':'Running',passed:zh?'固定测试通过':'Fixed fixtures passed',failed:zh?'未通过':'Failed',cancelled:zh?'已取消':'Cancelled'} as Record<string,string>)[platform.acceptanceStatus]} · {platform.acceptancePassed?.length??0}/14</small>
          {platform.acceptancePassed?.length?<small>{platform.acceptancePassed.map(item=>({openai:'OpenAI SSE',anthropic:'Anthropic SSE','openai-probe':'OpenAI probe','anthropic-probe':'Anthropic probe','openai-chat':'OpenAI chat','anthropic-chat':'Anthropic chat','file-edit':zh?'文件编辑':'File editing','documents-skills':zh?'多文档/Skills':'Documents/Skills','mcp-http':'MCP HTTP',research:zh?'联网研究模拟':'Research fixture','mcp-stdio':'MCP stdio','native-relay':zh?'原生中继真实SDK两轮':'Native relay / SDK two rounds','native-seed-edit':zh?'原生跨任务副本编辑':'Native seeded edit','native-documents':zh?'原生多文件检索读取':'Native multi-document reads'} as Record<string,string>)[item]??item).join(' · ')}</small>:null}
          {platform.acceptanceDiagnostic?<small role="status" style={{userSelect:'text'}}>{zh?'错误代码：':'Error: '}{platform.acceptanceDiagnostic}</small>:null}
          <small>{zh?'Shell 单独显示；离线模拟不等同于真实 API、外部 MCP 或设备权限验收。结果仅保留在本次 APP 进程内。':'Shell is reported separately. Offline fixtures are not live API, external MCP or device permission validation. Results are in-memory for this app process.'}</small>
        </>:null}
        {platform.detail ? <small role="status" style={{overflowWrap: "anywhere", userSelect: "text"}}>{platform.detail}</small> : null}
        {stage === 'smoke-passed' && plan.status === 'preview' && hasKey && !platform.busy ? <button type="button" disabled={checking || streaming} onClick={async () => {
          if (!window.confirm(zh ? '向当前已保存的 API 发送一次固定问候测试（最多请求 128 个输出 Token，可能产生费用）。不发送聊天历史，不启用工具。继续？' : 'Send one fixed greeting probe to the saved API (up to 128 requested output tokens; may incur a charge). No chat history or tools. Continue?')) return
          setChecking(true); setPlatformStatus(''); setProbeProfile(profileIdentity)
          try {
            const info = await startProviderCheck({profileId: id, baseUrl: provider.baseUrl, mode: provider.mode, model: provider.model})
            setPlatform(info)
            if (!info) setPlatformStatus(zh ? '原生 API 测试接口不可用' : 'Native API probe unavailable')
          } catch { setPlatformStatus(zh ? '无法启动真实 API 测试' : 'Could not start real API probe') }
          finally { setChecking(false) }
        }}>{zh ? '测试真实 Harness API（可能计费）' : 'Test real Harness API (may incur cost)'}</button> : null}
        {platform.providerStatus && platform.providerStatus !== 'not-tested' && probeProfile === profileIdentity ? <small role="status" style={{overflowWrap: "anywhere", userSelect: "text"}}>{zh ? '真实 API 测试：' : 'Real API probe: '}{({passed: zh ? '通过' : 'Passed', failed: zh ? '失败' : 'Failed', running: zh ? '测试中' : 'Running', cancelled: zh ? '已取消' : 'Cancelled'} as Record<string,string>)[platform.providerStatus] ?? platform.providerStatus}{platform.providerDetail ? ' · '+platform.providerDetail : ''}</small> : null}
        <small>{zh ? '本地自测证明运行时可用；真实 API 测试单独验证 SDK 网络闭环，不开放任意 Agent 工具。' : 'Local smoke verifies runtime; the separate real API test checks the SDK network path, not unrestricted Agent tools.'}</small>
      </> : <small>{zh ? '此 APK 未打包运行时，或设备不支持 ARM64 / Android 8+。' : 'Runtime not bundled, or device lacks ARM64 / Android 8+ support.'}</small>}
    </> : null}
  </section></>
}
