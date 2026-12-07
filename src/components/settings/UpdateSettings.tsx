import { useState } from 'react'
import { useSettings } from '../../services/settings.js'
import { checkForUpdate, APP_VERSION } from '../../services/updates.js'
import styles from './ProviderSettings.module.css'

export const UpdateSettings = () => {
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const [status, setStatus] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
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
      <small>{zh ? '非官方开源客户端 · 基于 DeepSeek Chat Demo (MIT)' : 'Unofficial open-source client · Based on DeepSeek Chat Demo (MIT)'}</small>
    </section>
  )
}
