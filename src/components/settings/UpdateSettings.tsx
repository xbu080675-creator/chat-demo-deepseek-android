import { useState } from 'react'
import { useSettings } from '../../services/settings.js'
import { checkForUpdate, APP_VERSION } from '../../services/updates.js'
import styles from './ProviderSettings.module.css'

export const UpdateSettings = () => {
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const [status, setStatus] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [diagnostic, setDiagnostic] = useState('')
  return (
    <section className={styles.section}>
      <strong>{zh ? '关于与更新' : 'About and updates'} · v{APP_VERSION}</strong>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setLink('')
        try {
          const update = await checkForUpdate()
          if (update) { setLink(update.url); setStatus((zh ? '发现新版本 ' : 'New version ') + update.version) }
          else setStatus(zh ? '暂无正式新版' : 'No newer stable release')
        } catch { setStatus(zh ? '检查失败，请确认网络后重试' : 'Update check failed. Try again.') }
        finally { setBusy(false) }
      }}>{busy ? (zh ? '检查中…' : 'Checking…') : (zh ? '检查新版本' : 'Check for updates')}</button>
      {status ? <small>{status}</small> : null}
      {link ? <a href={link} target="_blank" rel="noopener noreferrer">{zh ? '前往 GitHub 下载正式 APK' : 'Download signed APK from GitHub'}</a> : null}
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
      <small>{zh ? '非官方开源客户端 · 基于 DeepSeek Chat Demo (MIT)' : 'Unofficial open-source client · Based on DeepSeek Chat Demo (MIT)'}</small>
    </section>
  )
}
