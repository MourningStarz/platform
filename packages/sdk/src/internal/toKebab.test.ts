import { describe, expect, it } from 'vite-plus/test'

import { toKebab } from './toKebab'

describe('toKebab', () => {
  it.each([
    ['backgroundColor', 'background-color'],
    ['zIndex', 'z-index'],
    ['borderTopLeftRadius', 'border-top-left-radius'],
    ['WebkitTransition', '-webkit-transition'],
    ['MozAppearance', '-moz-appearance'],
    ['msTransform', '-ms-transform'],
    ['OTransition', '-o-transition'],
    ['background-color', 'background-color'],
    ['color', 'color'],
    ['gridTemplateColumns', 'grid-template-columns'],
  ])('converts %s to %s', (input, expected) => {
    expect(toKebab(input)).toBe(expected)
  })

  it('leaves a name without capitals alone', () => {
    expect(toKebab('margin')).toBe('margin')
  })

  it('does not treat a lower-case name that starts with ms as prefixed', () => {
    expect(toKebab('msg')).toBe('msg')
  })
})
