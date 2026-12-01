import { describe, expect, it } from 'vite-plus/test'

import { manifest } from '#test/fixtures'

import {
  gameManifestSchema,
  gameRequestSchema,
  negotiateProtocol,
  parseGameManifest,
  SdkError,
} from './index'

describe('gameManifestSchema', () => {
  it('accepts a valid manifest and applies defaults', () => {
    const parsed = gameManifestSchema.parse({ ...manifest, achievements: undefined })
    expect(parsed.achievements).toEqual([])
    expect(parsed.requiresIsolation).toBe(false)
  })

  it.each([
    ['uppercase id', { id: 'Sample' }],
    ['non-semver version', { version: 'v1' }],
    ['absolute entry', { entry: '/index.html' }],
    ['entry with a scheme', { entry: 'https://evil.test/index.html' }],
    ['entry escaping the bundle', { entry: 'a/../../index.html' }],
    ['inverted protocol range', { protocol: { max: 1, min: 2 } }],
    ['no outcomes', { outcomes: [] }],
    ['touch input', { input: ['touch'] }],
    ['unknown field', { extra: true }],
    ['duplicate checkpoint ids', { checkpoints: [{ id: 'a' }, { id: 'a' }] }],
  ])('rejects %s', (_, override) => {
    expect(parseGameManifest({ ...manifest, ...override }).success).toBe(false)
  })
})

describe('negotiateProtocol', () => {
  it('picks the highest common version', () => {
    expect(negotiateProtocol({ max: 3, min: 1 }, { max: 2, min: 1 })).toBe(2)
  })

  it('returns null when ranges do not overlap', () => {
    expect(negotiateProtocol({ max: 1, min: 1 }, { max: 3, min: 2 })).toBeNull()
  })
})

describe('gameRequestSchema', () => {
  it('rejects unknown request types', () => {
    expect(
      gameRequestSchema.safeParse({ id: 0, kind: 'request', payload: {}, type: 'eval' }).success,
    ).toBe(false)
  })

  it('rejects extra payload fields', () => {
    const message = { id: 0, kind: 'request', payload: { id: 'a', x: 1 }, type: 'checkpoint' }
    expect(gameRequestSchema.safeParse(message).success).toBe(false)
  })
})

describe('SdkError', () => {
  it('serializes to code and message', () => {
    expect(new SdkError('CONFLICT', 'nope').toJSON()).toEqual({ code: 'CONFLICT', message: 'nope' })
  })
})
