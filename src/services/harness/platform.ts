export type HarnessPlatformInfo = {
  abis: string[]
  sdkInt: number
  availableBytes?: number
  runtimeState: 'not-packaged'
  canExecute: false
}

export async function readHarnessPlatform(): Promise<HarnessPlatformInfo | null> {
  const native = (window as Window & { Capacitor?: { Plugins?: {
    ChatDemoHarness?: { platformInfo: () => Promise<HarnessPlatformInfo> }
  } } }).Capacitor?.Plugins?.ChatDemoHarness
  if (!native) return null
  const result = await native.platformInfo()
  if (!result || !Array.isArray(result.abis) || !Number.isInteger(result.sdkInt) ||
      result.runtimeState !== 'not-packaged' || result.canExecute !== false) return null
  return result
}
