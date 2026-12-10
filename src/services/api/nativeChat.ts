// Android native streaming transport.
type NativePlugin = {
  openStream(options: { id: string; url: string; key: string; anthropic: boolean; body: string }): Promise<{ contentType: string; gatewayRequestId?: string }>
  readStream(options: { id: string }): Promise<{ done: boolean; data?: string }>
  closeStream(options: { id: string }): Promise<void>
}

export type NativeFailure = { kind: 'network' | 'http' | 'protocol'; code: string; status?: number }
const failure = (error: unknown): NativeFailure => {
  const raw = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : ''
  const status = /^HTTP_(\d{3})$/.exec(raw)?.[1]
  if (status) return { kind: 'http', code: 'HTTP_' + status, status: Number(status) }
  if (['INVALID_URL', 'INVALID_KEY', 'INVALID_BODY', 'REQUEST_TOO_LARGE', 'TOO_MANY_STREAMS', 'BRIDGE_UNAVAILABLE', 'BACKGROUND_START_FAILED'].includes(raw)) {
    return { kind: 'protocol', code: raw }
  }
  return { kind: 'network', code: ['DNS', 'TLS', 'TIMEOUT', 'CONNECT', 'IO', 'STREAM_CLOSED', 'BACKGROUND_STOPPED', 'BUFFER_LIMIT'].includes(raw) ? raw : 'IO' }
}

export async function nativeChatRequest(
  url: string,
  apiKey: string,
  anthropic: boolean,
  body: string,
  signal: AbortSignal,
  makeError: (error: NativeFailure) => Error,
): Promise<Response | null> {
  const capacitor = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { ChatDemoChat?: NativePlugin } } }).Capacitor
  if (!capacitor?.isNativePlatform?.()) return null
  const plugin = capacitor.Plugins?.ChatDemoChat
  if (!plugin) throw makeError({ kind: 'protocol', code: 'BRIDGE_UNAVAILABLE' })
  if (signal.aborted) throw signal.reason
  const id = crypto.randomUUID()
  let ended = false
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  const close = () => {
    if (ended) return
    ended = true
    signal.removeEventListener('abort', abort)
    void plugin.closeStream({ id }).catch(() => {})
  }
  const abort = () => {
    close()
    try { controller?.error(signal.reason) } catch { /* stream already closed */ }
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    const opened = await plugin.openStream({ id, url, key: apiKey, anthropic, body })
    if (signal.aborted) {
      void plugin.closeStream({ id }).catch(() => {})
      throw signal.reason
    }
    const stream = new ReadableStream<Uint8Array>({
      start(value) { controller = value },
      async pull(value) {
        if (ended) return
        try {
          const chunk = await plugin.readStream({ id })
          if (ended) return
          if (chunk.done) { close(); value.close(); return }
          if (!chunk.data) throw new Error('IO')
          const binary = atob(chunk.data)
          value.enqueue(Uint8Array.from(binary, char => char.charCodeAt(0)))
        } catch (error) {
          if (ended) return
          close()
          try { value.error(makeError(failure(error))) } catch { /* stream already closed */ }
        }
      },
      cancel() { close() },
    })
    const headers = new Headers({ 'Content-Type': opened.contentType || 'application/octet-stream' })
    if (opened.gatewayRequestId && /^[A-Za-z0-9._:-]{1,256}$/.test(opened.gatewayRequestId)) headers.set('X-Oneapi-Request-Id', opened.gatewayRequestId)
    return new Response(stream, { status: 200, headers })
  } catch (error) {
    close()
    if (signal.aborted) throw signal.reason
    throw makeError(failure(error))
  }
}
