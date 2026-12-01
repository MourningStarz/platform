import { SdkError } from '#protocol/errors'

/**
 * A window-level message as seen by the game, reduced to the fields the handshake needs.
 */
export type WindowMessage = {
  data: unknown
  origin: string
  ports: readonly MessagePort[]
  source: unknown
}

/**
 * How the game client reaches its host before the private channel exists. The browser
 * implementation uses `window.parent`; tests and the harness supply their own.
 */
export type ClientTransport = {
  /**
   * Exact origin of the host page, for example `https://example.com`.
   */
  readonly hostOrigin: string
  /**
   * Whether a message source is the host window (for the browser, `window.parent`).
   */
  isHostWindow(source: unknown): boolean
  /**
   * Posts a handshake message to the host, targeted at `hostOrigin`.
   */
  postToHost(message: unknown): void
  /**
   * Listens for window-level messages. Returns an unsubscribe function.
   */
  subscribe(listener: (message: WindowMessage) => void): () => void
}

export type BrowserTransportOptions = {
  /**
   * Host origins the game may run under. The host passes its origin in the `?host=` query
   * parameter; anything not on this list is rejected before any message is sent.
   */
  allowedHostOrigins: readonly string[]
  /**
   * Query parameter carrying the host origin.
   */
  hostParam?: string
}

/**
 * Normalizes a string to a URL origin, or returns `null` when it is not an absolute http(s) origin.
 *
 * @param value The candidate origin.
 */
export const toOrigin = (value: string): null | string => {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.origin
  } catch {
    return null
  }
}

/**
 * Transport for a game running in an iframe.
 *
 * @throws {SdkError} `NOT_ALLOWED` when the `?host=` origin is missing or not on the allowlist.
 */
export const browserTransport = ({
  allowedHostOrigins,
  hostParam = 'host',
}: BrowserTransportOptions): ClientTransport => {
  // `globalThis` is the iframe's window in the browser; it has no `parent` outside one.
  const view = globalThis as Partial<Window> & typeof globalThis
  const { location, parent } = view
  if (!parent || !location || parent === view) {
    throw new SdkError('NOT_ALLOWED', 'The game must run inside a host iframe')
  }

  const requested = new URL(location.href).searchParams.get(hostParam)
  const hostOrigin = requested ? toOrigin(requested) : null
  const allowed = new Set(allowedHostOrigins.map((origin) => toOrigin(origin)).filter(Boolean))

  if (!hostOrigin || !allowed.has(hostOrigin)) {
    throw new SdkError('NOT_ALLOWED', 'Host origin is missing or not allowed')
  }

  return {
    hostOrigin,
    isHostWindow: (source) => source === parent,
    postToHost: (message) => {
      parent.postMessage(message, hostOrigin)
    },
    subscribe: (listener) => {
      const handler = (event: MessageEvent) => {
        listener({
          data: event.data,
          origin: event.origin,
          ports: event.ports,
          source: event.source,
        })
      }
      view.addEventListener('message', handler)
      return () => {
        view.removeEventListener('message', handler)
      }
    },
  }
}
