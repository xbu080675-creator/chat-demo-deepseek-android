export type VaultBridge = {
  read(): Promise<{ exists: boolean; document?: string }>
  write(options: { document: string; createOnly?: boolean }): Promise<{ saved: boolean }>
}
type Native = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: { ChatDemoVault?: VaultBridge } }
const capacitor = (): Native | undefined =>
  typeof window === 'undefined' ? undefined : (window as Window & { Capacitor?: Native }).Capacitor
export const isAndroidVault = () => capacitor()?.getPlatform?.() === 'android' || capacitor()?.isNativePlatform?.() === true
export function nativeVault(): VaultBridge {
  const vault = capacitor()?.Plugins?.ChatDemoVault
  if (!vault) throw new Error('VAULT_BRIDGE_UNAVAILABLE')
  return vault
}

export const LEGACY_API_KEYS = ['chat-demo:api-profile-state-v1', 'chat-demo:api-key', 'chat-demo:provider', 'chat-demo:model-ids'] as const
export type VaultStorage = Pick<Storage, 'getItem' | 'removeItem'>
export async function migrateVault<T>(
  vault: VaultBridge, storage: VaultStorage, legacyDocument: () => string, validate: (doc: string) => T
): Promise<T> {
  let stored = await vault.read()
  if (!stored.exists) {
    const document = legacyDocument()
    validate(document)
    const result = await vault.write({ document, createOnly: true })
    if (!result.saved) throw new Error('VAULT_SAVE_FAILED')
    stored = await vault.read()
    if (!stored.exists || stored.document !== document) throw new Error('VAULT_VERIFY_FAILED')
  }
  if (typeof stored.document !== 'string') throw new Error('VAULT_INVALID_DOCUMENT')
  const state = validate(stored.document)
  // If a removal fails, abort startup and retry against the already committed vault.
  // Never write the old document back to storage.
  for (const key of LEGACY_API_KEYS) {
    storage.removeItem(key)
    if (storage.getItem(key) !== null) throw new Error('VAULT_LEGACY_CLEANUP_FAILED')
  }
  return state
}
export async function saveVault(vault: VaultBridge, document: string) {
  const result = await vault.write({ document })
  if (!result.saved) throw new Error('VAULT_SAVE_FAILED')
}
