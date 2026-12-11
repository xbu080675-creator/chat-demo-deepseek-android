import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { AppErrorBoundary } from './app/AppErrorBoundary.js'
import { initializeApiVault, useSettings } from './services/settings.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupTheme()

const root = createRoot(document.getElementById('root') as HTMLElement)
const zh = useSettings.getState().locale === 'zh-CN'
const boot = async () => {
  root.render(<main style={{padding: 24}} role="status">{zh ? '正在验证系统密钥库…' : 'Verifying credential vault…'}</main>)
  try {
    await initializeApiVault()
    root.render(<AppErrorBoundary><App /></AppErrorBoundary>)
  } catch {
    root.render(<main style={{padding: 24}} role="alert">
      <h2>{zh ? '系统密钥库读取或迁移失败' : 'Credential vault read or migration failed'}</h2>
      <p>{zh ? '旧凭据不会被主动删除，现有密钥库不会被重置。请勿清除应用数据；重试或联系开发者。' : 'Existing credentials are not intentionally deleted and the vault is not reset. Do not clear app data. Retry or contact support.'}</p>
      <button onClick={() => void boot()}>{zh ? '重试' : 'Retry'}</button>
    </main>)
  }
}
void boot()
