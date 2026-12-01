import { describe, expect, it } from 'vite-plus/test'

import { toKebabCase } from './toKebabCase'

describe('toKebabCase', () => {
  it('keeps an already kebab string', () => {
    expect(toKebabCase('foo-bar')).toBe('foo-bar')
  })
  it('replaces underscores and lowercases', () => {
    expect(toKebabCase('Foo_Bar')).toBe('foo-bar')
  })
})
