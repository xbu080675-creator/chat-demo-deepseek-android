import { createRoot } from 'react-dom/client'
import { initializeApiVault, useSettings } from './services/settings.js'
import { App } from './app/App.js'
import { AppErrorBoundary } from './app/AppErrorBoundary.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupTheme()

const root = createRoot(document.getElementById('root') as HTMLElement)
async function boot() {
  const zh = useSettings.getState().locale === 'zh-CN'
  root.render(<main style={{ padding: 24 }} role="status">{zh ? '正在验证本机 API 密钥保险库…' : 'Verifying the local API credential vault…'}</main>)
  try {
    await initializeApiVault()
    root.render(<AppErrorBoundary><App /></AppErrorBoundary>)
  } catch {
    root.render(<main style={{ padding: 24 }} role="alert">
      <h2>{zh ? '无法打开 API 密钥保险库' : 'API credential vault unavailable'}</h2>
      <p>{zh ? '未清空密钥或聊天记录。请解锁设备并重试；不要卸载或清除应用数据。' : 'Credentials and chat history have not been reset. Unlock the device and retry; do not uninstall or clear app data.'}</p>
      <button onClick={() => void boot()}>{zh ? '重试' : 'Retry'}</button>
    </main>)
  }
}
void boot()
