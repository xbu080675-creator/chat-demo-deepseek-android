export type DeviceStatus = {
  backend: 'shizuku'
  status: 'disconnected' | 'unsupported' | 'authorized' | 'denied' | 'permission-required'
  serviceUid?: number
  canExecute: false
}
type Native = { status(): Promise<DeviceStatus>; requestAccess(): Promise<DeviceStatus> }
export async function queryDeviceAccess(request = false): Promise<DeviceStatus | null> {
  const native = (window as Window & { Capacitor?: { Plugins?: { ChatDemoDevice?: Native } } }).Capacitor?.Plugins?.ChatDemoDevice
  if (!native) return null
  const result = await (request ? native.requestAccess() : native.status())
  if (!result || result.backend !== 'shizuku' || result.canExecute !== false ||
    !['disconnected','unsupported','authorized','denied','permission-required'].includes(result.status)) return null
  return result
}
