import type { HarnessPlatformInfo } from './platform.js'

type SetupSnapshot = Pick<HarnessPlatformInfo, 'bundled'|'installedRuntime'|'busy'|'runtimeState'|'totalBytes'|'completedBytes'>
type SetupChoice = 'local'|'direct'|null

/** A valid existing runtime belongs to native restore, not the first-run installer.
 * No prompt or install is needed for direct mode on an unsupported device. */
export function initialRuntimeAction(info: SetupSnapshot | null, choice: SetupChoice, hasKey: boolean, engine: 'direct'|'harness'): 'wait'|'choose'|'continue' {
  if (!info?.bundled || info.installedRuntime) return 'continue'
  if (info.busy) return 'wait'
  return ((!choice && !hasKey) || engine === 'harness') ? 'choose' : 'continue'
}

export function runtimeSetupProgress(info: SetupSnapshot | null, error: boolean) {
  const ready = !error && info?.runtimeState === 'smoke-passed' && !info.busy
  const failed = error || (!!info && !info.busy && !ready)
  const bytes = info?.runtimeState === 'installing' || info?.runtimeState === 'copying-links'
  const total = bytes && Number.isFinite(info?.totalBytes) ? Math.max(0, info?.totalBytes ?? 0) : 0
  const completed = Math.max(0, Math.min(total, Number.isFinite(info?.completedBytes) ? info?.completedBytes ?? 0 : 0))
  return { ready, failed, total, completed }
}
