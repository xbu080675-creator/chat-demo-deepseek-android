import { useEffect, useState } from 'react'
import { queryDeviceAccess, type DeviceStatus } from '../../services/harness/device.js'
import styles from './ProviderSettings.module.css'

export function DeviceAccessSettings({ zh }: { zh: boolean }) {
  const [state, setState] = useState<DeviceStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    const refresh = () => { void queryDeviceAccess().then(v => { if (alive) setState(v) }).catch(() => { if (alive) setFailed(true) }) }
    refresh()
    window.addEventListener('chat-demo:resume', refresh)
    return () => { alive = false; window.removeEventListener('chat-demo:resume', refresh) }
  }, [])
  async function check(request: boolean) {
    setBusy(true); setFailed(false)
    try { setState(await queryDeviceAccess(request)) }
    catch { setFailed(true) }
    finally { setBusy(false) }
  }
  const labels = {
    disconnected: zh ? '服务未连接' : 'Service disconnected',
    unsupported: zh ? '服务版本不支持' : 'Unsupported service',
    authorized: zh ? '系统授权已取得' : 'System permission granted',
    denied: zh ? '授权被拒绝，请在 Shizuku 中管理授权' : 'Permission denied; manage it in Shizuku',
    'permission-required': zh ? '尚未授权' : 'Permission required',
  }
  return <section className={styles.section}>
    <strong>{zh ? '设备权限 · Shizuku' : 'Device permissions · Shizuku'}</strong>
    <small>{zh ? '可选增强权限。不需要 Root；先启动 Shizuku，再由你明确授权。当前仅检测和授权，不执行设备命令。' : 'Optional privilege broker. Start Shizuku, then explicitly grant permission. Status and authorization only; no device commands.'}</small>
    <small role="status">{failed ? (zh ? '检测失败' : 'Check failed') : state ? labels[state.status] : (zh ? '等待原生检测' : 'Awaiting native check')}</small>
    {state?.status === 'authorized' && typeof state.serviceUid === 'number' ? <small>UID {state.serviceUid}</small> : null}
    <button type="button" disabled={busy} onClick={() => void check(false)}>{zh ? '刷新 Shizuku 状态' : 'Refresh Shizuku status'}</button>
    {state?.status === 'permission-required' ? <button type="button" disabled={busy} onClick={() => void check(true)}>{zh ? '请求 Shizuku 授权' : 'Request Shizuku permission'}</button> : null}
    <small>{zh ? '授权不等于允许 Agent 操作手机。无线 ADB 后端尚未接入。' : 'Permission does not authorize Agent device actions. Wireless ADB backend is not integrated.'}</small>
  </section>
}
