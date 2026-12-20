import type { ClientTransport, WindowMessage } from '#client/transport'
import type { HostTransport } from '#host/transport'
import type {
  GameContext,
  GameRequest,
  GameRequestResult,
  GameRequestType,
  HostEventPayload,
  HostEventType,
  Response,
} from '#protocol/messages'
import type { ProtocolRange } from '#protocol/version'

import { SdkError } from '#protocol/errors'
import { CHANNEL, helloMessageSchema, hostInboundSchema } from '#protocol/messages'
import { negotiateProtocol, GAME_PROTOCOL_VERSION } from '#protocol/version'

/**
 * Stand-in for the host window, used as the `source` of messages the test host delivers.
 */
const HOST_WINDOW = Symbol('test-host-window')

type RequestOf<T extends GameRequestType> = Extract<GameRequest, { type: T }>

type Handler<T extends GameRequestType> = (
  request: RequestOf<T>,
) => GameRequestResult<T> | Promise<GameRequestResult<T>>

type Handlers = { [T in GameRequestType]?: Handler<T> }

export type TestHostOptions = {
  /**
   * Launch context overrides.
   */
  context?: Partial<Omit<GameContext, 'protocol'>>
  /**
   * Custom responses per request type. Throw an `SdkError` to simulate a host failure.
   */
  handlers?: Handlers
  /**
   * Origin the host claims.
   */
  origin?: string
  /**
   * Protocol versions the host supports.
   */
  protocol?: ProtocolRange
  /**
   * When `false`, the host ignores `hello`, to test handshake timeouts.
   */
  respondToHello?: boolean
  /**
   * When `false`, the host connects but never sends `init`.
   */
  sendInit?: boolean
}

export type TestHost = {
  /**
   * Closes the host's port. Call it in test teardown.
   */
  close: () => void
  /**
   * Resolves once the game has connected.
   */
  readonly connected: Promise<void>
  /**
   * Delivers a raw window-level message to the game, for testing origin and source checks.
   */
  deliver: (message: WindowMessage) => void
  /**
   * Sends a host event to the game.
   */
  emit: <T extends Exclude<HostEventType, 'init'>>(type: T, payload: HostEventPayload<T>) => void
  /**
   * Pings the game and resolves when it answers.
   */
  ping: () => Promise<void>
  /**
   * Sends a raw value over the port, for testing how the game handles bad input.
   */
  postRaw: (message: unknown) => void
  /**
   * The negotiated protocol version, once connected.
   */
  readonly protocol: null | number
  /**
   * Every valid request the game sent, in order.
   */
  readonly requests: readonly GameRequest[]
  /**
   * Every valid response the game sent to host requests such as pings, in order.
   */
  readonly responses: readonly Response[]
  /**
   * Pass this to `connect({ transport })`.
   */
  readonly transport: ClientTransport
  /**
   * Resolves with the earliest request of a type, waiting for one if none has arrived.
   */
  waitFor: <T extends GameRequestType>(type: T) => Promise<RequestOf<T>>
}

export type Loopback = {
  readonly clientTransport: ClientTransport
  /**
   * Delivers a window-level message to the host as if the game window had posted it, for testing
   * origin, source and handshake checks.
   */
  deliverToHost: (message: Partial<WindowMessage> & { data: unknown }) => void
  readonly gameOrigin: string
  readonly hostOrigin: string
  readonly hostTransport: HostTransport
}

/**
 * A pair of transports that connect a real `connect()` client to a real `createHost()` host in
 * memory, with the same origin and source checks as the browser. Messages are delivered in a
 * microtask, and the private channel is a real `MessageChannel`.
 */
export const createLoopback = ({
  gameOrigin = 'https://game.test',
  hostOrigin = 'https://host.test',
}: { gameOrigin?: string; hostOrigin?: string } = {}): Loopback => {
  const hostWindow = Symbol('host-window')
  const gameWindow = Symbol('game-window')
  const hostListeners = new Set<(message: WindowMessage) => void>()
  const gameListeners = new Set<(message: WindowMessage) => void>()
  const deliver = (listeners: Set<(message: WindowMessage) => void>, message: WindowMessage) => {
    queueMicrotask(() => {
      for (const listener of listeners) listener(message)
    })
  }
  const subscribeTo =
    (listeners: Set<(message: WindowMessage) => void>) =>
    (listener: (message: WindowMessage) => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  return {
    clientTransport: {
      hostOrigin,
      isHostWindow: (source) => source === hostWindow,
      postToHost: (message) => {
        deliver(hostListeners, { data: message, origin: gameOrigin, ports: [], source: gameWindow })
      },
      subscribe: subscribeTo(gameListeners),
    },
    deliverToHost: (message) => {
      deliver(hostListeners, {
        origin: gameOrigin,
        ports: [],
        source: gameWindow,
        ...message,
      })
    },
    gameOrigin,
    hostOrigin,
    hostTransport: {
      gameOrigin,
      isGameWindow: (source) => source === gameWindow,
      postToGame: (message, transfer) => {
        deliver(gameListeners, {
          data: message,
          origin: hostOrigin,
          ports: transfer,
          source: hostWindow,
        })
      },
      subscribe: subscribeTo(hostListeners),
    },
  }
}

const defaultResults: { [T in GameRequestType]: GameRequestResult<T> } = {
  achievement: null,
  audio: null,
  checkpoint: null,
  complete: null,
  error: null,
  exit: null,
  fullscreen: { granted: true },
  progress: null,
  ready: null,
}

const resolveResult = async <T extends GameRequestType>(
  handlers: Handlers,
  request: RequestOf<T>,
) => {
  const handler = handlers[request.type]
  return handler ? handler(request) : defaultResults[request.type]
}

/**
 * An in-memory host for unit tests: answers the handshake, records requests and lets tests send
 * events. It uses a real `MessageChannel`, so it exercises the same code path as the browser.
 */
export const createTestHost = ({
  context: contextOverrides = {},
  handlers = {},
  origin = 'https://host.test',
  protocol: hostProtocol = { max: GAME_PROTOCOL_VERSION, min: GAME_PROTOCOL_VERSION },
  respondToHello = true,
  sendInit = true,
}: TestHostOptions = {}): TestHost => {
  const listeners = new Set<(message: WindowMessage) => void>()
  const requests: GameRequest[] = []
  const responses: Response[] = []
  const waiters: { resolve: (request: GameRequest) => void; type: GameRequestType }[] = []
  const pongs = new Map<number, () => void>()
  const connected = Promise.withResolvers<undefined>()
  let port: MessagePort | undefined
  let protocol: null | number = null
  let nextPing = 0

  const deliver = (message: WindowMessage) => {
    queueMicrotask(() => {
      for (const listener of listeners) listener(message)
    })
  }

  const handleRequest = async (request: GameRequest) => {
    requests.push(request)
    const index = waiters.findIndex((waiter) => waiter.type === request.type)
    if (index !== -1) waiters.splice(index, 1)[0]?.resolve(request)
    try {
      const result = await resolveResult(handlers, request)
      port?.postMessage({ id: request.id, kind: 'response', ok: true, result })
    } catch (error) {
      const sdkError = error instanceof SdkError ? error : new SdkError('HOST_ERROR', String(error))
      port?.postMessage({ error: sdkError.toJSON(), id: request.id, kind: 'response', ok: false })
    }
  }

  const onPortMessage = (event: MessageEvent) => {
    const parsed = hostInboundSchema.safeParse(event.data)
    if (!parsed.success) return
    const message = parsed.data
    if (message.kind === 'request') {
      void handleRequest(message)
      return
    }
    responses.push(message)
    pongs.get(message.id)?.()
    pongs.delete(message.id)
  }

  const onHello = (data: unknown) => {
    if (!respondToHello || port) return
    const hello = helloMessageSchema.safeParse(data)
    if (!hello.success) return
    const version = negotiateProtocol(hello.data.protocol, hostProtocol)
    if (version === null) return
    protocol = version

    const channel = new MessageChannel()
    port = channel.port1
    port.addEventListener('message', onPortMessage)
    port.start()

    deliver({
      data: { channel: CHANNEL, protocol: version, type: 'connect' },
      origin,
      ports: [channel.port2],
      source: HOST_WINDOW,
    })

    if (sendInit) {
      const context: GameContext = {
        assetBase: './',
        capabilities: ['fullscreen', 'audio-duck', 'progress'],
        checkpoints: [],
        guest: true,
        locale: 'en-US',
        muted: false,
        params: {},
        reducedMotion: false,
        volume: 1,
        ...contextOverrides,
        protocol: version,
      }
      port.postMessage({ kind: 'event', payload: context, type: 'init' })
    }
    connected.resolve(undefined)
  }

  return {
    close: () => {
      port?.removeEventListener('message', onPortMessage)
      port?.close()
    },
    connected: connected.promise.then(() => undefined),
    deliver,
    emit: (type, payload) => {
      port?.postMessage({ kind: 'event', payload, type })
    },
    ping: () =>
      new Promise<void>((resolve, reject) => {
        if (!port) {
          reject(new SdkError('NOT_ALLOWED', 'Not connected'))
          return
        }
        const id = nextPing++
        pongs.set(id, resolve)
        port.postMessage({ id, kind: 'request', payload: {}, type: 'ping' })
      }),
    postRaw: (message) => {
      port?.postMessage(message)
    },
    get protocol() {
      return protocol
    },
    requests,
    responses,
    transport: {
      hostOrigin: origin,
      isHostWindow: (source) => source === HOST_WINDOW,
      postToHost: (message) => {
        queueMicrotask(() => {
          onHello(message)
        })
      },
      subscribe: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    },
    waitFor: <T extends GameRequestType>(type: T) => {
      const existing = requests.find((request): request is RequestOf<T> => request.type === type)
      if (existing) return Promise.resolve(existing)
      return new Promise<RequestOf<T>>((resolve) => {
        waiters.push({ resolve: resolve as (request: GameRequest) => void, type })
      })
    },
  }
}
