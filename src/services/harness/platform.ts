export type HarnessPlatformInfo = {
  abis: string[]
  sdkInt: number
  availableBytes?: number
  runtimeState: string
  canExecute: false
  bundled?: boolean
  busy?: boolean
  completedBytes?: number
  totalBytes?: number
  result?: string
  detail?: string
  realReady?: boolean
  realBusy?: boolean
  realState?: string
  realResponse?: string
  realDetail?: string
}

export type HarnessTextRequest = { profileId: string; mode: 'openai' | 'anthropic'; baseUrl: string; model: string; prompt: string }
type NativeHarness = {
  platformInfo: () => Promise<HarnessPlatformInfo>
  installAndCheck?: () => Promise<HarnessPlatformInfo>
  cancelCheck?: () => Promise<HarnessPlatformInfo>
  runText?: (request: HarnessTextRequest) => Promise<HarnessPlatformInfo>
}
function nativeHarness(): NativeHarness | undefined {
  return (window as Window & { Capacitor?: { Plugins?: {
    ChatDemoHarness?: NativeHarness
  } } }).Capacitor?.Plugins?.ChatDemoHarness
}
function validate(result: HarnessPlatformInfo): HarnessPlatformInfo | null {
  if (!result || !Array.isArray(result.abis) || !Number.isInteger(result.sdkInt) ||
      typeof result.runtimeState !== 'string' || result.canExecute !== false) return null
  return result
}
export async function readHarnessPlatform(): Promise<HarnessPlatformInfo | null> {
  const native = nativeHarness()
  return native ? validate(await native.platformInfo()) : null
}
export async function startHarnessCheck(): Promise<HarnessPlatformInfo | null> {
  const native = nativeHarness()
  return native?.installAndCheck ? validate(await native.installAndCheck()) : null
}
export async function cancelHarnessCheck(): Promise<HarnessPlatformInfo | null> {
  const native = nativeHarness()
  return native?.cancelCheck ? validate(await native.cancelCheck()) : null
}

export async function startHarnessText(request: HarnessTextRequest): Promise<HarnessPlatformInfo | null> {
  const native = nativeHarness()
  return native?.runText ? validate(await native.runText(request)) : null
}
