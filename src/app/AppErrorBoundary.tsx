import { Component, type ReactNode } from 'react'

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidCatch() {
    // Record time only; exception messages can contain user data.
    try { localStorage.setItem('chat-demo:last-render-error', new Date().toISOString()) } catch { /* storage unavailable */ }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main style={{ padding: 24, color: 'var(--dsw-alias-label-primary)' }}>
        <h2>界面遇到异常 / UI error</h2>
        <p>可以重新载入界面，不会主动清除本地数据。 / Reload without clearing local data.</p>
        <button type="button" onClick={() => window.location.reload()}>重新载入 / Reload</button>
      </main>
    )
  }
}
