export type HarnessPlatformInfo = {
  abis: string[]
  sdkInt: number
  availableBytes?: number
  runtimeState: string
  canExecute: false
  bundled?: boolean
  installedRuntime?: boolean
  busy?: boolean
  completedBytes?: number
  totalBytes?: number
  result?: string
  shellCheck?: "not-tested"|"verified"|"unavailable"|"unsafe"
  shellDiagnostic?: string
  acceptanceStatus?: "not-tested"|"running"|"passed"|"failed"|"cancelled"
  acceptancePassed?: string[]
  acceptanceDiagnostic?: string
  detail?: string
  providerStatus?: string
  providerDetail?: string
  chatState?: string
  lastConversation?: string
  sessionKind?: 'created'|'resumed'|''
  chatCompletedAt?: number
  chatActivity?: 'thinking'|'working'
  toolState?: string
  toolRequestId?: string
  toolApprovalId?: string
  toolPath?: string
  toolName?: string
  toolPreview?: string
  testedProfile?: { id: string; baseUrl: string; mode: string; model: string }
}

type NativeHarness = {
  platformInfo: () => Promise<HarnessPlatformInfo>
  answerReadTool?: (options:{requestId:string;approvalId:string;toolPath:string;allow:boolean}) => Promise<void>
  installAndCheck?: () => Promise<HarnessPlatformInfo>
  cancelCheck?: () => Promise<HarnessPlatformInfo>
  checkAcceptance?: (options:{confirmed:boolean}) => Promise<HarnessPlatformInfo>
  checkProvider?: (options: {profileId: string; baseUrl: string; mode: string; model: string; confirmed: boolean}) => Promise<HarnessPlatformInfo>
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

export async function startAcceptanceCheck():Promise<HarnessPlatformInfo|null>{
  const native=nativeHarness();return native?.checkAcceptance?validate(await native.checkAcceptance({confirmed:true})):null
}

export async function startProviderCheck(profile: {profileId: string; baseUrl: string; mode: string; model: string}): Promise<HarnessPlatformInfo | null> {
  const native = nativeHarness()
  return native?.checkProvider ? validate(await native.checkProvider({...profile, confirmed: true})) : null
}

export async function answerHarnessReadTool(requestId:string,approvalId:string,toolPath:string,allow:boolean):Promise<void>{
  const native=nativeHarness();if(!native?.answerReadTool)throw Error('TOOL_APPROVAL_UNAVAILABLE');await native.answerReadTool({requestId,approvalId,toolPath,allow})
}
