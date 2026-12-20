import type { WindowMessage } from '#client/transport'
import type { GameManifest, GameManifestInput } from '#protocol/manifest'
import type {
  Capability,
  GameContext,
  GameRequest,
  GameRequestResult,
  HostEventPayload,
  HostEventType,
} from '#protocol/messages'
import type { ProtocolRange } from '#protocol/version'
import type { HostTransport } from './transport'

import { SdkError } from '#protocol/errors'
import { MAX_RESULT_BYTES } from '#protocol/limits'
import { gameManifestSchema } from '#protocol/manifest'
import {
  CHANNEL,
  gameContextSchema,
  helloMessageSchema,
  hostEventSchema,
  hostInboundSchema,
} from '#protocol/messages'
import { GAME_PROTOCOL_VERSION, negotiateProtocol } from '#protocol/version'

type MaybePromise<T> = Promise<T> | T

/**
 * What the host page does for each request a game sends. A handler that is missing means the host
 * does not support that request: the game gets `UNSUPPORTED`, and the matching capability is left
 * out of the launch context.
 *
 * Ids and sizes are checked before a handler runs: a checkpoint, achievement or outcome that the
 * manifest does not declare never reaches it.
 */
export type HostAdapter = {
  /**
   * Records an achievement unlock. Called every time the game asks.
   */
  achievement?: (id: string) => MaybePromise<void>
  /**
   * Ducks, stops or restores the host's music (`audio-duck` capability).
   */
  audio?: (action: 'duck' | 'restore' | 'stop') => MaybePromise<void>
  /**
   * Records a checkpoint. Called once per id per session; repeats are answered without calling it.
   */
  checkpoint?: (id: string) => MaybePromise<void>
  /**
   * Records the session outcome. Called at most once per session, after a failed call may retry.
   * `result` is at most `MAX_RESULT_BYTES` bytes of JSON.
   */
  complete?: (outcome: string, result: Record<string, unknown> | undefined) => MaybePromise<void>
  /**
   * Receives an error the game reported.
   */
  error?: (error: { message: string; stack?: string | undefined }) => MaybePromise<void>
  /**
   * Leaves the game, for example by closing the frame.
   */
  exit?: () => MaybePromise<void>
  /**
   * Enters fullscreen and returns whether it was granted (`fullscreen` capability).
   */
  fullscreen?: () => MaybePromise<boolean>
  /**
   * Receives a progress hint from 0 to 1 (`progress` capability).
   */
  progress?: (value: number) => MaybePromise<void>
  /**
   * Called when the game says its first scene has loaded.
   */
  ready?: () => MaybePromise<void>
}

export type HostContext = Partial<Omit<GameContext, 'capabilities' | 'protocol'>> & {
  /**
   * Overrides the capabilities worked out from the adapter.
   */
  capabilities?: Capability[]
}

export type CreateHostOptions = {
  adapter?: HostAdapter
  /**
   * Launch context. Defaults: no params, guest, `en-US`, volume 1, nothing muted, no checkpoints
   * reached, `./` asset base.
   */
  context?: HostContext
  /**
   * Time to wait for the game's `hello`, in milliseconds. `connected` rejects with `TIMEOUT` after
   * it. Use `0` to wait without a limit.
   */
  handshakeTimeoutMs?: number
  /**
   * The game's `game.json`.
   */
  manifest: GameManifestInput
  /**
   * How many requests may be in progress at once before the host answers `RATE_LIMITED`.
   */
  maxConcurrentRequests?: number
  /**
   * Protocol versions this host supports. Defaults to the current version only.
   */
  protocol?: ProtocolRange
  /**
   * Time allowed for a `ping` to be answered, in milliseconds.
   */
  requestTimeoutMs?: number
  /**
   * Reaches the game window, usually {@link iframeTransport}.
   */
  transport: HostTransport
}

export type Host = {
  /**
   * Closes the private channel and stops listening. Pending pings are rejected.
   */
  close: () => void
  /**
   * Resolves once the game has connected and been sent its launch context. Rejects with `TIMEOUT`
   * when no valid `hello` arrives in time.
   */
  readonly connected: Promise<void>
  /**
   * Sends an event to the game. Fails with `NOT_ALLOWED` when not connected.
   */
  emit: <T extends Exclude<HostEventType, 'init'>>(type: T, payload: HostEventPayload<T>) => void
  readonly manifest: GameManifest
  /**
   * Pings the game and resolves when it answers.
   */
  ping: () => Promise<void>
  /**
   * The negotiated protocol version, once connected.
   */
  readonly protocol: null | number
  /**
   * Resolves when the game reports its first scene has loaded.
   */
  readonly ready: Promise<void>
  /**
   * `waiting` for `hello`, `connected`, or `closed`.
   */
  readonly state: 'closed' | 'connected' | 'waiting'
}

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
const DEFAULT_MAX_CONCURRENT_REQUESTS = 16

const resultSize = (result: unknown) => new TextEncoder().encode(JSON.stringify(result)).length

const toSdkError = (error: unknown, type: string): SdkError => {
  if (error instanceof SdkError) {
    return new SdkError(error.code, error.message.slice(0, 1000))
  }
  // Anything else is a bug or an internal failure; do not send its message to the game.
  return new SdkError('HOST_ERROR', `The host failed to handle ${type}`)
}

const capabilitiesFor = (adapter: HostAdapter): Capability[] => {
  const capabilities: Capability[] = []
  if (adapter.fullscreen) capabilities.push('fullscreen')
  if (adapter.audio) capabilities.push('audio-duck')
  if (adapter.progress) capabilities.push('progress')
  return capabilities
}

/**
 * Host side of the handshake and request channel for one game.
 *
 * Waits for the game's `hello` on the window, checks that it comes from the game window and origin
 * with the right manifest id, negotiates a protocol version, transfers one end of a private
 * `MessageChannel` and sends the launch context. After that it validates every request, checks ids
 * and sizes against the manifest, and passes accepted ones to the adapter.
 *
 * A host serves one connection. If the game reloads, close this host and create another.
 *
 * @throws {SdkError} `INVALID` when the manifest or launch context is invalid.
 */
export const createHost = ({
  adapter = {},
  context: contextInput = {},
  handshakeTimeoutMs = DEFAULT_HANDSHAKE_TIMEOUT_MS,
  manifest: manifestInput,
  maxConcurrentRequests = DEFAULT_MAX_CONCURRENT_REQUESTS,
  protocol: hostProtocol = { max: GAME_PROTOCOL_VERSION, min: GAME_PROTOCOL_VERSION },
  requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  transport,
}: CreateHostOptions): Host => {
  const parsedManifest = gameManifestSchema.safeParse(manifestInput)
  if (!parsedManifest.success) {
    throw new SdkError('INVALID', `Invalid game manifest: ${parsedManifest.error.message}`)
  }
  const manifest = parsedManifest.data

  const { capabilities = capabilitiesFor(adapter), ...contextRest } = contextInput
  const baseContext = {
    assetBase: './',
    capabilities,
    checkpoints: [],
    guest: true,
    locale: 'en-US',
    muted: false,
    params: {},
    reducedMotion: false,
    volume: 1,
    ...contextRest,
  }
  // The protocol is only known after the handshake; validate the rest now.
  const checkedContext = gameContextSchema.safeParse({ ...baseContext, protocol: 1 })
  if (!checkedContext.success) {
    throw new SdkError('INVALID', `Invalid launch context: ${checkedContext.error.message}`)
  }

  const connected = Promise.withResolvers<undefined>()
  const ready = Promise.withResolvers<undefined>()
  // Callers may never await these; their rejection must not be reported as unhandled.
  connected.promise.catch(() => undefined)
  ready.promise.catch(() => undefined)

  const pings = new Map<
    number,
    { reject: (error: SdkError) => void; resolve: () => void; timer: ReturnType<typeof setTimeout> }
  >()
  const reached = new Set(baseContext.checkpoints)
  const recording = new Map<string, Promise<void>>()
  let state: 'closed' | 'connected' | 'waiting' = 'waiting'
  let negotiated: null | number = null
  let port: MessagePort | undefined
  let handshakeTimer: ReturnType<typeof setTimeout> | undefined
  // Set once the window listener exists; close and the listener refer to each other.
  let unsubscribe: () => void = () => undefined
  let completion: 'done' | 'running' | undefined
  let inFlight = 0
  let nextPing = 0

  const declares = (list: readonly { id: string }[], id: string) =>
    list.some((item) => item.id === id)

  /**
   * Returns the adapter handler, or fails with `UNSUPPORTED` when the host does not offer it.
   */
  const need = <T>(handler: T | undefined, type: string): T => {
    if (!handler) throw new SdkError('UNSUPPORTED', `This host does not support ${type}`)
    return handler
  }

  const handleRequest = async (
    request: GameRequest,
  ): Promise<GameRequestResult<GameRequest['type']>> => {
    switch (request.type) {
      case 'achievement': {
        const { id } = request.payload
        if (!declares(manifest.achievements, id)) {
          throw new SdkError('INVALID', `Achievement "${id}" is not declared in the manifest`)
        }
        await need(adapter.achievement, 'achievement')(id)
        return null
      }
      case 'audio': {
        const { action } = request.payload
        await need(adapter.audio, 'audio')(action)
        return null
      }
      case 'checkpoint': {
        const { id } = request.payload
        if (!declares(manifest.checkpoints, id)) {
          throw new SdkError('INVALID', `Checkpoint "${id}" is not declared in the manifest`)
        }
        if (reached.has(id)) return null
        const existing = recording.get(id)
        if (existing) {
          await existing
          return null
        }
        const recorded = Promise.resolve(need(adapter.checkpoint, 'checkpoint')(id))
        recording.set(id, recorded)
        try {
          await recorded
          reached.add(id)
        } finally {
          recording.delete(id)
        }
        return null
      }
      case 'complete': {
        const { outcome, result } = request.payload
        if (!declares(manifest.outcomes, outcome)) {
          throw new SdkError('INVALID', `Outcome "${outcome}" is not declared in the manifest`)
        }
        if (result !== undefined && resultSize(result) > MAX_RESULT_BYTES) {
          throw new SdkError('TOO_LARGE', `Result exceeds ${String(MAX_RESULT_BYTES)} bytes`)
        }
        if (completion) {
          throw new SdkError('NOT_ALLOWED', 'The outcome was already reported this session')
        }
        completion = 'running'
        try {
          await need(adapter.complete, 'complete')(outcome, result)
        } catch (error) {
          // A failed report may be retried; only an accepted outcome ends the session.
          completion = undefined
          throw error
        }
        completion = 'done'
        return null
      }
      case 'error': {
        // Nothing to answer for an unhandled report; it is only informational.
        await adapter.error?.(request.payload)
        return null
      }
      case 'exit': {
        await need(adapter.exit, 'exit')()
        return null
      }
      case 'fullscreen': {
        const granted = await need(adapter.fullscreen, 'fullscreen')()
        return { granted }
      }
      case 'progress': {
        const { value } = request.payload
        await need(adapter.progress, 'progress')(value)
        return null
      }
      case 'ready': {
        await adapter.ready?.()
        ready.resolve(undefined)
        return null
      }
    }
  }

  const respond = (message: unknown) => {
    port?.postMessage(message)
  }

  const onRequest = async (request: GameRequest) => {
    if (inFlight >= maxConcurrentRequests) {
      respond({
        error: new SdkError('RATE_LIMITED', 'Too many requests in progress').toJSON(),
        id: request.id,
        kind: 'response',
        ok: false,
      })
      return
    }
    inFlight += 1
    try {
      const result = await handleRequest(request)
      respond({ id: request.id, kind: 'response', ok: true, result })
    } catch (error) {
      respond({
        error: toSdkError(error, request.type).toJSON(),
        id: request.id,
        kind: 'response',
        ok: false,
      })
    } finally {
      inFlight -= 1
    }
  }

  const onPortMessage = (event: MessageEvent) => {
    const parsed = hostInboundSchema.safeParse(event.data)
    if (!parsed.success) {
      // Answer unknown requests so the game does not wait; drop everything else.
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
    if (message.kind === 'request') {
      void onRequest(message)
      return
    }
    const entry = pings.get(message.id)
    if (!entry) return
    pings.delete(message.id)
    clearTimeout(entry.timer)
    entry.resolve()
  }

  const close = () => {
    if (state === 'closed') return
    state = 'closed'
    clearTimeout(handshakeTimer)
    unsubscribe()
    port?.removeEventListener('message', onPortMessage)
    port?.close()
    for (const entry of pings.values()) {
      clearTimeout(entry.timer)
      entry.reject(new SdkError('NOT_ALLOWED', 'The connection is closed'))
    }
    pings.clear()
    const error = new SdkError('NOT_ALLOWED', 'The host was closed')
    connected.reject(error)
    ready.reject(error)
  }

  const onWindowMessage = (message: WindowMessage) => {
    if (state !== 'waiting') return
    if (message.origin !== transport.gameOrigin || !transport.isGameWindow(message.source)) return
    const hello = helloMessageSchema.safeParse(message.data)
    if (!hello.success || hello.data.manifestId !== manifest.id) return
    const version = negotiateProtocol(hello.data.protocol, hostProtocol)
    if (version === null) return

    const channel = new MessageChannel()
    try {
      transport.postToGame({ channel: CHANNEL, protocol: version, type: 'connect' }, [
        channel.port2,
      ])
    } catch (error) {
      channel.port1.close()
      channel.port2.close()
      connected.reject(toSdkError(error, 'connect'))
      close()
      return
    }
    clearTimeout(handshakeTimer)
    state = 'connected'
    negotiated = version
    port = channel.port1
    port.addEventListener('message', onPortMessage)
    port.start()
    const init: GameContext = { ...baseContext, protocol: version }
    port.postMessage({ kind: 'event', payload: init, type: 'init' })
    connected.resolve(undefined)
  }

  unsubscribe = transport.subscribe(onWindowMessage)
  if (handshakeTimeoutMs > 0) {
    handshakeTimer = setTimeout(() => {
      if (state !== 'waiting') return
      connected.reject(new SdkError('TIMEOUT', 'The game did not connect in time'))
      close()
    }, handshakeTimeoutMs)
  }

  return {
    close,
    connected: connected.promise,
    emit: (type, payload) => {
      if (state !== 'connected' || !port) {
        throw new SdkError('NOT_ALLOWED', 'The game is not connected')
      }
      const message = { kind: 'event', payload, type }
      if (!hostEventSchema.safeParse(message).success) {
        throw new SdkError('INVALID', `Invalid ${type} event`)
      }
      port.postMessage(message)
    },
    manifest,
    ping: () =>
      new Promise<void>((resolve, reject) => {
        if (state !== 'connected' || !port) {
          reject(new SdkError('NOT_ALLOWED', 'The game is not connected'))
          return
        }
        const id = nextPing++
        const timer = setTimeout(() => {
          pings.delete(id)
          reject(new SdkError('TIMEOUT', 'The game did not answer the ping in time'))
        }, requestTimeoutMs)
        pings.set(id, { reject, resolve, timer })
        port.postMessage({ id, kind: 'request', payload: {}, type: 'ping' })
      }),
    get protocol() {
      return negotiated
    },
    ready: ready.promise,
    get state() {
      return state
    },
  }
}
