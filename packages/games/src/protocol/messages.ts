import { z } from 'zod'

import { sdkErrorDataSchema } from './errors'
import { slugSchema } from './manifest'

/**
 * Tag on every window-level message so hosts and games ignore unrelated `postMessage` traffic.
 * After the handshake all traffic moves to a private `MessageChannel` port.
 */
export const CHANNEL = 'homestuck-games'

// --- Handshake (window.postMessage) -----------------------------------------------------------------

/**
 * Game to host, posted to `window.parent` with the host origin as target.
 */
export const helloMessageSchema = z.strictObject({
  channel: z.literal(CHANNEL),
  client: z.string().max(64),
  manifestId: slugSchema,
  protocol: z.strictObject({ max: z.int().positive(), min: z.int().positive() }),
  type: z.literal('hello'),
})

export type HelloMessage = z.infer<typeof helloMessageSchema>

/**
 * Host to game, posted to the iframe window with one transferred `MessagePort`.
 */
export const connectMessageSchema = z.strictObject({
  channel: z.literal(CHANNEL),
  protocol: z.int().positive(),
  type: z.literal('connect'),
})

export type ConnectMessage = z.infer<typeof connectMessageSchema>

// --- Context ----------------------------------------------------------------------------------------

/**
 * Capabilities a host may offer. Games check them with `sdk.has()`.
 */
export const capabilitySchema = z.enum(['fullscreen', 'audio-duck', 'progress'])

export type Capability = z.infer<typeof capabilitySchema>

/**
 * Launch context the host sends once, right after connecting.
 */
export const gameContextSchema = z.strictObject({
  assetBase: z.string().max(2048),
  capabilities: z.array(capabilitySchema),
  checkpoints: z.array(slugSchema),
  guest: z.boolean(),
  locale: z.string().min(2).max(35),
  muted: z.boolean(),
  params: z.record(z.string(), z.unknown()),
  protocol: z.int().positive(),
  reducedMotion: z.boolean(),
  volume: z.number().min(0).max(1),
})

export type GameContext = z.infer<typeof gameContextSchema>

// --- Requests (port) --------------------------------------------------------------------------------

const requestId = z.int().nonnegative()

const request = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.strictObject({ id: requestId, kind: z.literal('request'), payload, type: z.literal(type) })

const empty = z.strictObject({})

/**
 * Requests a game sends to the host. Each resolves when the host responds.
 */
export const gameRequestSchema = z.discriminatedUnion('type', [
  request('ready', empty),
  request('checkpoint', z.strictObject({ id: slugSchema })),
  request(
    'complete',
    z.strictObject({ outcome: slugSchema, result: z.record(z.string(), z.unknown()).optional() }),
  ),
  request('achievement', z.strictObject({ id: slugSchema })),
  request('progress', z.strictObject({ value: z.number().min(0).max(1) })),
  request('audio', z.strictObject({ action: z.enum(['duck', 'stop', 'restore']) })),
  request('fullscreen', empty),
  request('exit', empty),
  request(
    'error',
    z.strictObject({ message: z.string().max(2000), stack: z.string().max(8000).optional() }),
  ),
])

export type GameRequest = z.infer<typeof gameRequestSchema>
export type GameRequestType = GameRequest['type']
export type GameRequestPayload<T extends GameRequestType> = Extract<
  GameRequest,
  { type: T }
>['payload']

/**
 * Result schema per game request type; the client validates what the host returns.
 */
export const gameRequestResultSchemas = {
  achievement: z.null(),
  audio: z.null(),
  checkpoint: z.null(),
  complete: z.null(),
  error: z.null(),
  exit: z.null(),
  fullscreen: z.strictObject({ granted: z.boolean() }),
  progress: z.null(),
  ready: z.null(),
} satisfies Record<GameRequestType, z.ZodType>

export type GameRequestResult<T extends GameRequestType> = z.infer<
  (typeof gameRequestResultSchemas)[T]
>

/**
 * Requests the host sends to the game. The client answers them automatically.
 */
export const hostRequestSchema = z.discriminatedUnion('type', [request('ping', empty)])

export type HostRequest = z.infer<typeof hostRequestSchema>

// --- Responses (port) -------------------------------------------------------------------------------

export const responseSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    id: requestId,
    kind: z.literal('response'),
    ok: z.literal(true),
    result: z.unknown(),
  }),
  z.strictObject({
    error: sdkErrorDataSchema,
    id: requestId,
    kind: z.literal('response'),
    ok: z.literal(false),
  }),
])

export type Response = z.infer<typeof responseSchema>

// --- Events (port, host to game) --------------------------------------------------------------------

const event = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.strictObject({ kind: z.literal('event'), payload, type: z.literal(type) })

export const hostEventSchema = z.discriminatedUnion('type', [
  event('init', gameContextSchema),
  event('pause', empty),
  event('resume', empty),
  event('volume', z.strictObject({ volume: z.number().min(0).max(1) })),
  event('mute', z.strictObject({ muted: z.boolean() })),
  event('reducedMotion', z.strictObject({ enabled: z.boolean() })),
  event('visibility', z.strictObject({ visible: z.boolean() })),
])

export type HostEvent = z.infer<typeof hostEventSchema>
export type HostEventType = HostEvent['type']
export type HostEventPayload<T extends HostEventType> = Extract<HostEvent, { type: T }>['payload']

/**
 * Everything the game may receive on its port.
 */
export const gameInboundSchema = z.union([hostEventSchema, hostRequestSchema, responseSchema])

/**
 * Everything the host may receive on its port.
 */
export const hostInboundSchema = z.union([gameRequestSchema, responseSchema])
