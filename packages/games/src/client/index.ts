import type { GameManifest, GameManifestInput } from '#protocol/manifest'
import type {
  Capability,
  GameContext,
  GameRequestPayload,
  GameRequestResult,
  GameRequestType,
  HostEventPayload,
  HostEventType,
} from '#protocol/messages'
import type { ClientTransport } from './transport'

import { SdkError } from '#protocol/errors'
import { MAX_RESULT_BYTES } from '#protocol/limits'
import { gameManifestSchema } from '#protocol/manifest'
import {
  CHANNEL,
  connectMessageSchema,
  gameInboundSchema,
  gameRequestResultSchemas,
  gameRequestSchema,
} from '#protocol/messages'
import { CLIENT_VERSION } from '#protocol/version'

import { browserTransport } from './transport'

export { browserTransport, toOrigin } from './transport'
export type { BrowserTransportOptions, ClientTransport, WindowMessage } from './transport'

export { MAX_RESULT_BYTES } from '#protocol/limits'

export type ConnectOptions = {
  /**
   * Host origins allowed for the default browser transport. Ignored when `transport` is given.
   */
  allowedHostOrigins?: readonly string[]
  /**
   * The game's `game.json`.
   */
  manifest: GameManifestInput
  /**
   * Time allowed for each request to the host, in milliseconds.
   */
  requestTimeoutMs?: number
  /**
   * Time allowed for the handshake (connect and init), in milliseconds.
   */
  timeoutMs?: number
  /**
   * Custom transport, for tests and the harness. Defaults to {@link browserTransport}.
   */
  transport?: ClientTransport
}

type SubscribableEvent = Exclude<HostEventType, 'init'>
type Listener<T extends HostEventType> = (payload: HostEventPayload<T>) => void
type AnyListener = (payload: never) => void

/**
 * The connected game-side API.
 */
export type GameClient = {
  readonly achievements: { unlock: (id: string) => Promise<void> }
  readonly audio: { request: (action: 'duck' | 'restore' | 'stop') => Promise<void> }
  /**
   * Reports a checkpoint declared in the manifest. Idempotent; resolves when the host records it.
   */
  checkpoint: (id: string) => Promise<void>
  /**
   * Disconnects from the host and rejects pending requests.
   */
  close: () => void
  /**
   * Reports the session outcome. Allowed once per session.
   */
  complete: (outcome: string, result?: Record<string, unknown>) => Promise<void>
  /**
   * Launch context, kept current as the host sends volume, mute and reduced-motion events.
   */
  readonly context: Readonly<GameContext>
  /**
   * Asks the host to leave the game.
   */
  exit: () => Promise<void>
  readonly fullscreen: { request: () => Promise<boolean> }
  /**
   * Whether the host offers a capability.
   */
  has: (capability: Capability) => boolean
  readonly manifest: GameManifest
  /**
   * Subscribes to a host event. Returns an unsubscribe function.
   */
  on: <T extends SubscribableEvent>(type: T, listener: Listener<T>) => () => void
  /**
   * Optional progress hint for the host UI, from 0 to 1.
   */
  progress: (value: number) => Promise<void>
  /**
   * Tells the host the first scene has loaded.
   */
  ready: () => Promise<void>
  /**
   * Reports an unexpected error to the host. Never throws.
   */
  reportError: (error: unknown) => Promise<void>
}

const toError = (value: unknown): Error =>
  value instanceof Error ? value : new Error(String(value))

const withTimeout = <T>(promise: Promise<T>, ms: number, message: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new SdkError('TIMEOUT', message))
    }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(toError(error))
      },
    )
  })

/**
 * Waits for the host's `connect` message and returns its port and negotiated protocol.
 */
const awaitConnect = (transport: ClientTransport, manifest: GameManifest) =>
  new Promise<{ port: MessagePort; protocol: number }>((resolve) => {
    const unsubscribe = transport.subscribe((message) => {
      if (message.origin !== transport.hostOrigin || !transport.isHostWindow(message.source)) return
      const parsed = connectMessageSchema.safeParse(message.data)
      const port = message.ports[0]
      if (!parsed.success || !port || message.ports.length !== 1) return
      const { protocol } = parsed.data
      if (protocol < manifest.protocol.min || protocol > manifest.protocol.max) return
      unsubscribe()
      resolve({ port, protocol })
    })
    transport.postToHost({
      channel: CHANNEL,
      client: CLIENT_VERSION,
      manifestId: manifest.id,
      protocol: manifest.protocol,
      type: 'hello',
    })
  })

/**
 * Connects a game to its host: sends `hello`, receives a private `MessageChannel` port, then waits
 * for the launch context.
 *
 * @throws {SdkError} `INVALID` for a bad manifest, `NOT_ALLOWED` for a disallowed host, `TIMEOUT`
 *   when the host does not answer in time.
 */
export const connect = async ({
  allowedHostOrigins = [],
  manifest: manifestInput,
  requestTimeoutMs = 10_000,
  timeoutMs = 10_000,
  transport,
}: ConnectOptions): Promise<GameClient> => {
  const parsedManifest = gameManifestSchema.safeParse(manifestInput)
  if (!parsedManifest.success) {
    throw new SdkError('INVALID', `Invalid game manifest: ${parsedManifest.error.message}`)
  }
  const manifest = parsedManifest.data

  const { port, protocol } = await withTimeout(
    awaitConnect(transport ?? browserTransport({ allowedHostOrigins }), manifest),
    timeoutMs,
    'Host did not connect in time',
  )

  const listeners = new Map<HostEventType, Set<AnyListener>>()
  const pending = new Map<
    number,
    {
      reject: (error: SdkError) => void
      resolve: (value: unknown) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  const init = Promise.withResolvers<GameContext>()
  let context: GameContext | undefined
  let closed = false
  let nextId = 0

  const send = async <T extends GameRequestType>(
    type: T,
    payload: GameRequestPayload<T>,
  ): Promise<GameRequestResult<T>> => {
    if (closed) throw new SdkError('NOT_ALLOWED', 'The connection is closed')
    const id = nextId++
    const message = { id, kind: 'request', payload, type }
    if (!gameRequestSchema.safeParse(message).success) {
      throw new SdkError('INVALID', `Invalid ${type} request`)
    }
    const raw = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new SdkError('TIMEOUT', `Host did not answer ${type} in time`))
      }, requestTimeoutMs)
      pending.set(id, { reject, resolve, timer })
      port.postMessage(message)
    })
    const result = gameRequestResultSchemas[type].safeParse(raw)
    if (!result.success) throw new SdkError('HOST_ERROR', `Host sent an invalid ${type} result`)
    return result.data as GameRequestResult<T>
  }

  const reportError = async (error: unknown) => {
    const err = toError(error)
    const payload = {
      message: err.message.slice(0, 2000),
      ...(err.stack ? { stack: err.stack.slice(0, 8000) } : {}),
    }
    await send('error', payload).catch(() => undefined)
  }

  const respond = (message: unknown) => {
    port.postMessage(message)
  }

  const onMessage = (event: MessageEvent) => {
    const parsed = gameInboundSchema.safeParse(event.data)
    if (!parsed.success) {
      // Answer unknown requests so the host does not wait; drop everything else.
      const data = event.data as { id?: unknown; kind?: unknown } | null
      if (data?.kind === 'request' && typeof data.id === 'number' && Number.isInteger(data.id)) {
        respond({
          error: new SdkError('UNSUPPORTED', 'Unknown request').toJSON(),
          id: data.id,
          kind: 'response',
          ok: false,
        })
      }
      return
    }
    const message = parsed.data
    switch (message.kind) {
      case 'request': {
        respond({ id: message.id, kind: 'response', ok: true, result: null })
        return
      }
      case 'response': {
        const entry = pending.get(message.id)
        if (!entry) return
        pending.delete(message.id)
        clearTimeout(entry.timer)
        if (message.ok) entry.resolve(message.result)
        else entry.reject(new SdkError(message.error.code, message.error.message))
        return
      }
      case 'event': {
        if (message.type === 'init') {
          if (!context) {
            context = { ...message.payload, protocol }
            init.resolve(context)
          }
          return
        }
        if (!context) return
        if (message.type === 'volume') context.volume = message.payload.volume
        if (message.type === 'mute') context.muted = message.payload.muted
        if (message.type === 'reducedMotion') context.reducedMotion = message.payload.enabled
        for (const listener of listeners.get(message.type) ?? []) {
          try {
            listener(message.payload as never)
          } catch (error) {
            void reportError(error)
          }
        }
      }
    }
  }

  const close = () => {
    if (closed) return
    closed = true
    port.removeEventListener('message', onMessage)
    port.close()
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer)
      entry.reject(new SdkError('NOT_ALLOWED', 'The connection is closed'))
      pending.delete(id)
    }
  }

  port.addEventListener('message', onMessage)
  port.start()

  let ctx: GameContext
  try {
    ctx = await withTimeout(init.promise, timeoutMs, 'Host did not send the launch context in time')
  } catch (error) {
    close()
    throw error
  }

  const declared = (list: { id: string }[], id: string, kind: string) => {
    if (!list.some((item) => item.id === id)) {
      throw new SdkError('INVALID', `${kind} "${id}" is not declared in the manifest`)
    }
  }

  const checkpoints = new Map<string, Promise<void>>(
    ctx.checkpoints.map((id) => [id, Promise.resolve()]),
  )
  let completion: Promise<void> | undefined

  return {
    achievements: {
      unlock: async (id) => {
        declared(manifest.achievements, id, 'Achievement')
        await send('achievement', { id })
      },
    },
    audio: {
      request: async (action) => {
        await send('audio', { action })
      },
    },
    checkpoint: async (id) => {
      declared(manifest.checkpoints, id, 'Checkpoint')
      const existing = checkpoints.get(id)
      if (existing) return existing
      const recorded = send('checkpoint', { id }).then(() => undefined)
      checkpoints.set(id, recorded)
      // A failed report may be retried.
      recorded.catch(() => checkpoints.delete(id))
      return recorded
    },
    close,
    complete: async (outcome, result) => {
      declared(manifest.outcomes, outcome, 'Outcome')
      if (completion)
        throw new SdkError('NOT_ALLOWED', 'complete() was already called this session')
      if (result !== undefined) {
        let json: string
        try {
          json = JSON.stringify(result)
        } catch {
          throw new SdkError('INVALID', 'Result must be JSON-serializable')
        }
        if (new TextEncoder().encode(json).length > MAX_RESULT_BYTES) {
          throw new SdkError('TOO_LARGE', `Result exceeds ${String(MAX_RESULT_BYTES)} bytes`)
        }
      }
      const sent = send('complete', result === undefined ? { outcome } : { outcome, result }).then(
        () => undefined,
      )
      completion = sent
      // A failed report may be retried; only an accepted outcome ends the session.
      sent.catch(() => {
        if (completion === sent) completion = undefined
      })
      return sent
    },
    get context() {
      return ctx
    },
    exit: async () => {
      await send('exit', {})
    },
    fullscreen: {
      request: async () => {
        if (!ctx.capabilities.includes('fullscreen')) {
          throw new SdkError('UNSUPPORTED', 'The host does not offer fullscreen')
        }
        const { granted } = await send('fullscreen', {})
        return granted
      },
    },
    has: (capability) => ctx.capabilities.includes(capability),
    manifest,
    on: (type, listener) => {
      const set = listeners.get(type) ?? new Set<AnyListener>()
      const entry: AnyListener = listener
      set.add(entry)
      listeners.set(type, set)
      return () => {
        set.delete(entry)
      }
    },
    progress: async (value) => {
      await send('progress', { value: Math.min(1, Math.max(0, value)) })
    },
    ready: async () => {
      await send('ready', {})
    },
    reportError,
  }
}
