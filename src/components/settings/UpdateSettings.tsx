import { useState } from 'react'
import { NativeUpdateSettings } from './NativeUpdateSettings.js'
import { useSettings } from '../../services/settings.js'
import { checkForUpdate, APP_VERSION, nativeUpdater } from '../../services/updates.js'
import styles from './ProviderSettings.module.css'

export const UpdateSettings = ({part='all'}:{part?:'all'|'about'|'background'}) => {
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const [status, setStatus] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [diagnostic, setDiagnostic] = useState('')
  const [background, setBackground] = useState('')
  const native = () => (window as Window & { Capacitor?: { Plugins?: { ChatDemoChat?: { backgroundStatus: () => Promise<{ unrestricted?: boolean; activeStreams?: number }>; openBatterySettings: () => Promise<void> } } } }).Capacitor?.Plugins?.ChatDemoChat
  return (
    <section className={styles.section}>
      {part!=='background'?<><strong>{zh ? '关于与更新' : 'About and updates'} · v{APP_VERSION}</strong>
      {nativeUpdater()?<NativeUpdateSettings zh={zh}/>:<><button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setLink('')
        try {
          const update = await checkForUpdate()
          if (update) { setLink(update.url); setStatus((zh ? '发现新版本 ' : 'New version ') + update.version) }
          else setStatus(zh ? '暂无正式新版' : 'No newer stable release')
        } catch { setStatus(zh ? '检查失败，请确认网络后重试' : 'Update check failed. Try again.') }
        finally { setBusy(false) }
      }}>{busy ? (zh ? '检查中…' : 'Checking…') : (zh ? '检查新版本' : 'Check for updates')}</button>
      {status ? <small>{status}</small> : null}
      {link ? <a href={link} target="_blank" rel="noopener noreferrer">{zh ? '前往 GitHub 下载正式 APK' : 'Download signed APK from GitHub'}</a> : null}</>}
      <button type="button" onClick={async () => {
        try {
          const native = (window as Window & { Capacitor?: { Plugins?: { ChatDemoChat?: { lastExit: () => Promise<{ reason?: number; timestamp?: number }> } } } }).Capacitor
          const result = await native?.Plugins?.ChatDemoChat?.lastExit()
          const reason = result?.reason
          const labels: Record<number, string> = zh
            ? { 3: '内存不足', 4: 'Java 崩溃', 5: '原生崩溃', 6: '应用无响应', 9: '资源超限', 10: '用户或系统结束进程', 11: '用户停止' }
            : { 3: 'Low memory', 4: 'Java crash', 5: 'Native crash', 6: 'ANR', 9: 'Excessive resources', 10: 'User/system requested exit', 11: 'User stopped' }
          const renderError = localStorage.getItem('chat-demo:last-render-error')
          setDiagnostic([reason === undefined ? (zh ? '无可用进程退出记录' : 'No process exit record') :
            (labels[reason] ?? (zh ? '其他退出原因' : 'Other exit')) + ' (' + reason + ')' +
            (result?.timestamp ? ' · ' + new Date(result.timestamp).toLocaleString() : ''),
            renderError ? (zh ? '界面异常记录：' : 'UI error: ') + renderError : ''].filter(Boolean).join(' / '))
        } catch { setDiagnostic(zh ? '暂时无法读取诊断' : 'Diagnostics unavailable') }
      }}>{zh ? '查看最近退出诊断' : 'View last exit diagnostic'}</button>
      {diagnostic ? <small role="status">{diagnostic}</small> : null}
      </>:null}
      {part!=='about'?<><strong>{zh ? '后台生成保护' : 'Background generation protection'}</strong>
      <button type="button" onClick={async () => {
        try {
          const value = await native()?.backgroundStatus()
          setBackground(value?.unrestricted === undefined ? (zh ? '仅 Android 支持' : 'Android only') :
            (value.unrestricted ? (zh ? '系统电池优化已豁免' : 'Battery optimization exempt') : (zh ? '仍受系统电池优化限制' : 'Battery optimization is enabled')) +
            ' · ' + (zh ? '活动请求：' : 'Active requests: ') + (value.activeStreams ?? '—'))
        } catch { setBackground(zh ? '无法读取系统状态' : 'System status unavailable') }
      }}>{zh ? '检查后台保护状态' : 'Check background protection'}</button>
      <button type="button" onClick={async () => {
        try { const plugin = native(); if (!plugin) throw new Error(); await plugin.openBatterySettings() }
        catch { setBackground(zh ? '请手动打开系统应用电池设置' : 'Open system app battery settings manually') }
      }}>{zh ? '打开系统电池优化设置' : 'Open battery optimization settings'}</button>
      {background ? <small role="status">{background}</small> : null}
      <small>{zh ? '仅生成中启动前台服务。建议在系统应用管理中允许后台活动；强制停止、系统杀进程及厂商限制仍可能中断生成，不自动重发付费请求。' : 'Foreground service only during generation. Allow background activity in system settings. Force-stop, process death and OEM restrictions may interrupt requests; no automatic paid retry.'}</small>
      </>:null}
      {part!=='background'?<small>{zh ? '非官方开源客户端 · 基于 DeepSeek Chat Demo (MIT)' : 'Unofficial open-source client · Based on DeepSeek Chat Demo (MIT)'}</small>:null}
    </section>
  )
}
