import { z } from 'zod'

/**
 * Lowercase `a-z0-9` words joined by single hyphens, for example `crab-apple-chase`.
 */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Semver 2.0.0 (no leading `v`).
 */
const SEMVER =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i

export const slugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(SLUG, 'Expected lowercase a-z0-9 words joined by hyphens')

/**
 * A declared identifier such as a checkpoint, outcome or achievement.
 */
const declaredIdSchema = z.strictObject({ id: slugSchema })

const protocolRangeSchema = z
  .strictObject({
    max: z.int().positive(),
    min: z.int().positive(),
  })
  .refine((range) => range.min <= range.max, 'protocol.min must not exceed protocol.max')

/**
 * Relative path inside the bundle: no scheme, no leading slash, no `..` segments.
 */
const relativePathSchema = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (path) =>
      !/^[a-z][a-z\d+.-]*:/i.test(path) &&
      !path.startsWith('/') &&
      !path.includes('\\') &&
      !path.split('/').includes('..'),
    'Expected a relative path inside the bundle',
  )

export const inputDeviceSchema = z.enum(['keyboard', 'mouse'])

export type InputDevice = z.infer<typeof inputDeviceSchema>

const uniqueIds = (list: { id: string }[] | undefined) =>
  !list || new Set(list.map((item) => item.id)).size === list.length

/**
 * The `game.json` manifest at the root of every game bundle.
 *
 * Validated in CI, in the upload pipeline and by the host before launch. `params` is a JSON Schema
 * for the launch parameters writers set per page; it is stored as-is and validated against by the
 * consumer.
 */
export const gameManifestSchema = z
  .strictObject({
    a11y: z.strictObject({ reducedMotion: z.boolean() }).optional(),
    achievements: z.array(declaredIdSchema).max(256).default([]),
    afterComplete: z.enum(['close', 'stay']).optional(),
    aspect: z.enum(['16:9', '4:3', 'free']),
    audio: z.enum(['own', 'over-music']),
    checkpoints: z.array(declaredIdSchema).max(256).default([]),
    engine: z.string().min(1).max(32),
    entry: relativePathSchema,
    id: slugSchema,
    input: z.array(inputDeviceSchema).min(1),
    minSize: z
      .strictObject({
        height: z.int().positive(),
        width: z.int().positive(),
      })
      .optional(),
    outcomes: z.array(declaredIdSchema).min(1).max(64),
    params: z.record(z.string(), z.unknown()).optional(),
    protocol: protocolRangeSchema,
    requiresIsolation: z.boolean().default(false),
    saveSchemaVersion: z.int().positive().optional(),
    title: z.string().min(1).max(120),
    version: z.string().regex(SEMVER, 'Expected a semver version such as 1.3.0'),
  })
  .refine((m) => uniqueIds(m.checkpoints), {
    message: 'Checkpoint ids must be unique',
    path: ['checkpoints'],
  })
  .refine((m) => uniqueIds(m.outcomes), {
    message: 'Outcome ids must be unique',
    path: ['outcomes'],
  })
  .refine((m) => uniqueIds(m.achievements), {
    message: 'Achievement ids must be unique',
    path: ['achievements'],
  })

/**
 * A manifest as written in `game.json` (defaults not yet applied).
 */
export type GameManifestInput = z.input<typeof gameManifestSchema>

/**
 * A parsed manifest with defaults applied.
 */
export type GameManifest = z.output<typeof gameManifestSchema>

/**
 * Parses and validates a `game.json` value.
 *
 * @param value The raw manifest, for example from `JSON.parse`.
 */
export const parseGameManifest = (value: unknown) => gameManifestSchema.safeParse(value)
