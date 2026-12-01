import { describe, expect, it } from 'vite-plus/test'

import { toKebabCase } from './toKebabCase'

describe('toKebabCase', () => {
  it('splits camel case', () => {
    expect(toKebabCase('fooBar')).toBe('foo-bar')
  })
  it('splits pascal case', () => {
    expect(toKebabCase('FooBar')).toBe('foo-bar')
  })
  it('keeps an already kebab string', () => {
    expect(toKebabCase('foo-bar')).toBe('foo-bar')
  })
  it('replaces underscores and spaces, and lowercases', () => {
    expect(toKebabCase('Foo_Bar baz')).toBe('foo-bar-baz')
  })
})
