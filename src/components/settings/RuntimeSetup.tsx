import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { useSettings } from '../../services/settings.js'
import { readHarnessPlatform, startHarnessCheck, type HarnessPlatformInfo } from '../../services/harness/platform.js'
import { ensureApiKey, openSettings } from './settingsDialogState.js'
import './runtime-setup.css'

const choiceKey = 'chat-demo:runtime-setup-choice-v1'
type Choice = 'local' | 'direct'
function savedChoice(): Choice | null {
  try {
    const value = localStorage.getItem(choiceKey)
    return value === 'local' || value === 'direct' ? value : null
  } catch { return null }
}
function remember(choice: Choice) {
  try { localStorage.setItem(choiceKey, choice) } catch { /* settings remain usable */ }
}
type SetupState = { visible: boolean; info: HarnessPlatformInfo | null; error: boolean }
const useSetup = create<SetupState>(() => ({ visible: false, info: null, error: false }))

/** Fresh native installation only. A matching installed runtime is restored by
 * the native host using its receipt, not by rerunning installAndCheck here.
 * Explicitly choosing local starts one offline native task; configuring the API
 * and appearance is independent of that task. */
export function RuntimeSetupGuide() {
  const zh = useSettings(s => s.locale === 'zh-CN')
  const [show, setShow] = useState(false)
  const [tracking, setTracking] = useState(false)
  const chosen = useRef(false)
  useEffect(() => {
    let active = true
    let timer: number | undefined
    const inspect = async () => {
      try {
        const info = await readHarnessPlatform()
        if (!active) return
        if (info?.bundled && !info.installedRuntime && info.busy) {
          timer = window.setTimeout(() => void inspect(), 350)
          return
        }
        const settings = useSettings.getState()
        if (info?.bundled && !info.installedRuntime && !info.busy &&
            (!savedChoice() && !settings.apiKey || settings.chatEngine === 'harness')) {
          setShow(true)
        } else {
          ensureApiKey()
        }
      } catch {
        if (active) ensureApiKey()
      }
    }
    void inspect()
    return () => { active = false; if (timer !== undefined) window.clearTimeout(timer) }
  }, [])
  useEffect(() => {
    if (!tracking) return
    let active = true
    let timer: number | undefined
    const poll = async () => {
      try {
        const info = await readHarnessPlatform()
        if (!active) return
        if (!info) throw Error('runtime unavailable')
        useSetup.setState({ info, error: info.runtimeState === 'error' || info.runtimeState === 'cancelled' })
        if (info.busy) timer = window.setTimeout(() => void poll(), 700)
        else setTracking(false)
      } catch {
        if (active) {
          useSetup.setState({ error: true })
          setTracking(false)
        }
      }
    }
    timer = window.setTimeout(() => void poll(), 300)
    return () => { active = false; if (timer !== undefined) window.clearTimeout(timer) }
  }, [tracking])
  const choose = (choice: Choice) => {
    if (chosen.current) return
    chosen.current = true
    remember(choice)
    setShow(false)
    if (choice === 'local') {
      useSetup.setState({ visible: true, info: null, error: false })
      void startHarnessCheck().then(info => {
        if (!info) throw Error('runtime unavailable')
        useSetup.setState({ info })
        setTracking(true)
      }).catch(() => {
        // A concurrent native restore may have won the lock; observe it rather
        // than starting another install. Terminal failures are shown honestly.
        setTracking(true)
      })
    }
    ensureApiKey()
  }
  return show ? <Modal title={zh ? '选择你的工作方式' : 'Choose how to work'} onClose={() => choose('direct')}>
    <div className="runtime-setup-guide">
      <p>{zh ? '普通聊天可以直接使用模型 API；本机 Agent 需要一次性准备 Ubuntu、Node.js 和 Harness。' : 'Direct chat uses your model API. Local Agent needs a one-time Ubuntu, Node.js and Harness setup.'}</p>
      <button type="button" onClick={() => choose('local')}>
        <strong>{zh ? '本机 Agent 工作站' : 'Local Agent workstation'}</strong>
        <small>{zh ? '后台准备运行环境，同时配置 API 和外观。不调用付费模型。' : 'Prepare the runtime in the background while setting up API and appearance. No paid model calls.'}</small>
      </button>
      <button type="button" onClick={() => choose('direct')}>
        <strong>{zh ? '先使用普通聊天' : 'Start with direct chat'}</strong>
        <small>{zh ? '跳过本机环境，之后可在设置中安装。' : 'Skip the local runtime and install it later in Settings.'}</small>
      </button>
    </div>
  </Modal> : null
}

/** The same task snapshot is visible in chat and settings. No extra polling
 * or installs are started by either progress view. */
export function RuntimeSetupProgress() {
  const zh = useSettings(s => s.locale === 'zh-CN')
  const { visible, info, error } = useSetup()
  if (!visible) return null
  const ready = info?.runtimeState === 'smoke-passed' && !info.busy
  const failed = error || (!!info && !info.busy && !ready)
  const bytes = info?.runtimeState === 'installing' || info?.runtimeState === 'copying-links'
  const total = bytes ? info?.totalBytes ?? 0 : 0
  const completed = Math.max(0, Math.min(total, info?.completedBytes ?? 0))
  const labels: Record<string, [string, string]> = {
    verifying: ['检查运行时清单', 'Checking manifest'],
    installing: ['解压运行环境', 'Extracting runtime'],
    'copying-links': ['准备兼容文件', 'Preparing compatible files'],
    'creating-links': ['建立文件链接', 'Creating file links'],
    starting: ['启动本机引擎', 'Starting local engine'],
    'sdk-smoke': ['首次离线验证', 'First offline verification'],
  }
  const label = ready ? (zh ? '本机运行环境已就绪' : 'Local runtime ready')
    : failed ? (zh ? '运行环境准备未完成' : 'Runtime preparation incomplete')
    : (labels[info?.runtimeState ?? '']?.[zh ? 0 : 1] ?? (zh ? '正在后台准备运行环境' : 'Preparing runtime in the background'))
  return <div className="runtime-setup-progress" role="status">
    <div><strong>{label}</strong>{total > 0 && !ready && !failed ? <small>{Math.floor(completed / total * 100)}%</small> : null}</div>
    {!ready && !failed ? <progress value={total > 0 ? completed : undefined} max={total > 0 ? total : undefined}/> : null}
    {failed && info?.detail ? <small>{info.detail}</small> : null}
    {ready || failed ? <div>
      <Button variant="outlined" size="s" onClick={() => openSettings('harness')}>{zh ? '本机引擎设置' : 'Engine settings'}</Button>
      <Button variant="outlined" size="s" onClick={() => useSetup.setState({visible: false})}>{zh ? '关闭' : 'Dismiss'}</Button>
    </div> : <small>{zh ? '可以继续配置模型或使用普通聊天，无需停留在此页。' : 'Continue configuring models or using direct chat; no need to stay here.'}</small>}
  </div>
}
