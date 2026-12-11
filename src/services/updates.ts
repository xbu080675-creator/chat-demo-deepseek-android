export const APP_VERSION = '0.0.41'
const REPO = 'xbu080675-creator/chat-demo-deepseek-android'

export async function checkForUpdate(): Promise<{version: string; url: string} | null> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store',
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('Update check failed')
  const release = await response.json() as { tag_name?: string; assets?: { name?: string }[]; draft?: boolean; prerelease?: boolean }
  const tag = release.tag_name ?? ''
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag) ||
      !release.assets?.some((asset) => asset.name === `chat-demo-android-${tag}.apk`)) return null
  const version = tag.slice(1)
  const next = version.split('.').map(Number)
  const current = APP_VERSION.split('.').map(Number)
  const difference = next.map((value, i) => value - current[i]).find((value) => value !== 0) ?? 0
  return difference > 0 ? { version, url: `https://github.com/${REPO}/releases/tag/${tag}` } : null
}

export type UpdateState={state:'idle'|'checking'|'current'|'available'|'downloading'|'verifying'|'ready'|'error'|'cancelled';busy:boolean;error:string;version:string;source:string;channel?:UpdateChannel;received:number;total:number}
export type UpdateChannel='stable'|'test'
type UpdateBridge={checkUpdate:(x:{channel:UpdateChannel;mirror:string})=>Promise<UpdateState>;updateStatus:()=>Promise<UpdateState>;downloadUpdate:()=>Promise<UpdateState>;cancelUpdate:()=>Promise<UpdateState>;installUpdate:()=>Promise<{permissionRequired:boolean}>}
export const nativeUpdater=()=> (window as Window&{Capacitor?:{Plugins?:{ChatDemoUpdate?:UpdateBridge}}}).Capacitor?.Plugins?.ChatDemoUpdate
