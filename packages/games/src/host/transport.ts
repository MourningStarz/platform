import type { WindowMessage } from '#client/transport'

import { toOrigin } from '#client/transport'
import { SdkError } from '#protocol/errors'

/**
 * How the host reaches the game window before the private channel exists. The browser
 * implementation uses the iframe's `contentWindow`; tests supply their own.
 */
export type HostTransport = {
  /**
   * Exact origin the game is served from, for example `https://games.example.com`.
   */
  readonly gameOrigin: string
  /**
   * Whether a message source is the game window (for the browser, the iframe's `contentWindow`).
   */
  isGameWindow(source: unknown): boolean
  /**
   * Posts a handshake message to the game, targeted at `gameOrigin`, transferring `transfer`.
   */
  postToGame(message: unknown, transfer: MessagePort[]): void
  /**
   * Listens for window-level messages. Returns an unsubscribe function.
   */
  subscribe(listener: (message: WindowMessage) => void): () => void
}

type MessageTarget = Pick<Window, 'addEventListener' | 'removeEventListener'>

export type IframeTransportOptions = {
  /**
   * Origin the game is served from. Defaults to the origin of the iframe's `src`.
   */
  gameOrigin?: string
  /**
   * The game iframe, usually from {@link createGameFrame}.
   */
  iframe: Pick<HTMLIFrameElement, 'contentWindow' | 'src'>
  /**
   * Window that receives the game's messages. Defaults to `globalThis`.
   */
  view?: MessageTarget
}

/**
 * Transport for a host page talking to a game iframe.
 *
 * @throws {SdkError} `INVALID` when the game origin is not an absolute http(s) origin.
 */
export const iframeTransport = ({
  gameOrigin: gameOriginInput,
  iframe,
  view = globalThis,
}: IframeTransportOptions): HostTransport => {
  const gameOrigin = toOrigin(gameOriginInput ?? iframe.src)
  if (!gameOrigin) throw new SdkError('INVALID', 'Game origin must be an absolute http(s) origin')
  return {
    gameOrigin,
    isGameWindow: (source) => source !== null && source === iframe.contentWindow,
    postToGame: (message, transfer) => {
      const target = iframe.contentWindow
      if (!target) throw new SdkError('NOT_ALLOWED', 'The game frame is not attached')
      target.postMessage(message, gameOrigin, transfer)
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

export type GameFrameOptions = {
  /**
   * Adds `fullscreen` to the iframe's `allow` list.
   */
  allowFullscreen?: boolean
  /**
   * Document to create the iframe in. Defaults to `globalThis.document`.
   */
  document?: Pick<Document, 'createElement'>
  /**
   * Origin of the host page, passed to the game as `?host=`. Defaults to `location.origin`.
   */
  hostOrigin?: string
  /**
   * Query parameter carrying the host origin. Must match the game's `hostParam`.
   */
  hostParam?: string
  /**
   * Absolute URL of the game's entry file.
   */
  src: string
  /**
   * Accessible name for the frame.
   */
  title: string
}

/**
 * Creates a sandboxed iframe for a game. The iframe is not attached to the document.
 *
 * The sandbox grants `allow-scripts allow-same-origin` so the game keeps its own origin, which the
 * handshake depends on. That combination is only safe when the game runs on a different origin from
 * the host, so a same-origin `src` is refused.
 *
 * @throws {SdkError} `INVALID` for a bad `src` or host origin, `NOT_ALLOWED` when the game would
 *   run on the host's origin.
 */
export const createGameFrame = ({
  allowFullscreen = false,
  document = globalThis.document,
  hostOrigin: hostOriginInput = globalThis.location?.origin ?? '',
  hostParam = 'host',
  src,
  title,
}: GameFrameOptions): { gameOrigin: string; iframe: HTMLIFrameElement } => {
  const gameOrigin = toOrigin(src)
  const hostOrigin = toOrigin(hostOriginInput)
  if (!gameOrigin) throw new SdkError('INVALID', 'Game src must be an absolute http(s) URL')
  if (!hostOrigin) throw new SdkError('INVALID', 'Host origin must be an absolute http(s) origin')
  if (gameOrigin === hostOrigin) {
    throw new SdkError('NOT_ALLOWED', 'Games must be served from a different origin than the host')
  }
  const url = new URL(src)
  url.searchParams.set(hostParam, hostOrigin)
  const iframe = document.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  iframe.setAttribute('allow', allowFullscreen ? 'autoplay; fullscreen' : 'autoplay')
  iframe.setAttribute('referrerpolicy', 'strict-origin')
  iframe.setAttribute('title', title)
  iframe.setAttribute('src', url.href)
  return { gameOrigin, iframe }
}
