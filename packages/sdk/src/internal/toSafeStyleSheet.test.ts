import type { CSSSelector } from './css'
import type { StyleSheetRejection } from './toSafeStyleSheet'

import { describe, expect, it } from 'vite-plus/test'

import { toSafeStyleSheet } from './toSafeStyleSheet'

const collect = () => {
  const rejections: StyleSheetRejection[] = []
  return { onReject: (rejection: StyleSheetRejection) => rejections.push(rejection), rejections }
}

describe('toSafeStyleSheet', () => {
  it('writes theme variables like the site appearance component does', () => {
    const css = toSafeStyleSheet({
      '.dark': { '--background': 'oklch(0.2 0 0)', '--card-foreground': '#fafafa' },
      ':root': { '--background': '#ffffff', '--radius': '0.625rem' },
    })
    expect(css).toBe(
      [
        '.dark {',
        '  --background: oklch(0.2 0 0);',
        '  --card-foreground: #fafafa;',
        '}',
        ':root {',
        '  --background: #ffffff;',
        '  --radius: 0.625rem;',
        '}',
      ].join('\n'),
    )
  })

  it('converts standard property names to kebab case and keeps custom ones as written', () => {
    expect(toSafeStyleSheet({ body: { '--myVar': '1', backgroundColor: 'red' } })).toBe(
      'body {\n  --myVar: 1;\n  background-color: red;\n}',
    )
  })

  it('nests rules and conditional at-rules', () => {
    expect(
      toSafeStyleSheet({
        '@media (prefers-color-scheme: dark)': { ':root': { '--background': 'black' } },
      }),
    ).toBe('@media (prefers-color-scheme: dark) {\n  :root {\n    --background: black;\n  }\n}')
  })

  it('wraps output in a cascade layer', () => {
    expect(toSafeStyleSheet({ ':root': { '--a': '1' } }, { layer: 'theme' })).toBe(
      '@layer theme {\n:root {\n  --a: 1;\n}\n}',
    )
  })

  it('throws on an invalid layer name', () => {
    expect(() => toSafeStyleSheet({}, { layer: 'theme} body {' })).toThrow(TypeError)
  })

  it('skips empty and undefined values instead of writing empty declarations', () => {
    expect(toSafeStyleSheet({ ':root': { '--a': '', '--b': undefined, '--c': '  ' } })).toBe('')
  })

  it('returns an empty string for no input', () => {
    expect(toSafeStyleSheet(undefined)).toBe('')
    expect(toSafeStyleSheet(null)).toBe('')
  })

  it.each([
    ['closing the style element', '</style><script>alert(1)</script>'],
    ['ending the declaration and adding a rule', 'red; } body { display: none'],
    ['opening a block', 'red {'],
    ['a comment', 'red /* x */'],
    ['an unterminated comment', 'red /*'],
    ['a backslash escape', String.raw`\3c /style\3e`],
    ['!important', 'red !important'],
    ['an at-rule', '@import "x.css"'],
    ['url()', 'url(https://example.test/pixel.png)'],
    ['URL() in upper case with a space', 'URL (https://example.test/pixel.png)'],
    ['image-set()', '-webkit-image-set("a.png" 1x)'],
    ['expression()', 'expression(alert(1))'],
    ['an unbalanced parenthesis', 'oklch(0.2 0 0'],
    ['an unbalanced quote', '"Geist'],
    ['a newline', 'red\nblue'],
    ['a null character', 'red\u0000'],
    ['a value over the length limit', 'a'.repeat(257)],
  ])('drops a value containing %s', (_, value) => {
    const { onReject, rejections } = collect()
    expect(toSafeStyleSheet({ ':root': { '--background': value } }, { onReject })).toBe('')
    expect(rejections).toHaveLength(1)
    expect(rejections[0]?.property).toBe('--background')
  })

  it('keeps safe declarations next to dropped ones', () => {
    const { onReject, rejections } = collect()
    const css = toSafeStyleSheet(
      { ':root': { '--a': '#000', '--b': 'red;}', '--c': 'rgb(0 0 0 / 50%)' } },
      { onReject },
    )
    expect(css).toBe(':root {\n  --a: #000;\n  --c: rgb(0 0 0 / 50%);\n}')
    expect(rejections.map((rejection) => rejection.property)).toEqual(['--b'])
  })

  it.each([
    ['a brace', ':root{} body'],
    ['a semicolon', ':root;'],
    ['a less-than sign', '</style>'],
    ['an at-rule that is not conditional', '@import url(x)'],
    ['a comment', ':root /* x */'],
    ['a backslash', String.raw`.a\:b`],
  ])('drops a rule whose selector contains %s', (_, selector) => {
    const { onReject, rejections } = collect()
    expect(toSafeStyleSheet({ [selector]: { '--a': '1' } }, { onReject })).toBe('')
    expect(rejections[0]?.selector).toBe(selector)
  })
  it('drops property names that are not CSS identifiers', () => {
    const { onReject, rejections } = collect()
    const input = { ':root': { '--a;b': '1', 'color:red': 'x' } } as unknown as CSSSelector
    expect(toSafeStyleSheet(input, { onReject })).toBe('')
    expect(rejections).toHaveLength(2)
  })

  it('drops non-finite numbers and non-primitive values', () => {
    const { onReject, rejections } = collect()
    expect(
      toSafeStyleSheet(
        { ':root': { '--a': Number.NaN, '--b': Number.POSITIVE_INFINITY, '--c': 2 } },
        { onReject },
      ),
    ).toBe(':root {\n  --c: 2;\n}')
    expect(rejections).toHaveLength(2)
  })

  it('writes plain numbers only where CSS accepts them', () => {
    const { onReject, rejections } = collect()
    const css = toSafeStyleSheet(
      {
        '.a': { '--n': 3, margin: 0, opacity: 0.5, width: 100, zIndex: 2 },
      },
      { onReject },
    )
    expect(css).toBe('.a {\n  --n: 3;\n  margin: 0;\n  opacity: 0.5;\n  z-index: 2;\n}')
    expect(rejections).toHaveLength(1)
    expect(rejections[0]?.property).toBe('width')
    expect(rejections[0]?.reason).toBe("Number needs a unit; pass a string such as '100px'")
  })

  it('writes plain numbers for grid lines, line clamps, tab size and SVG strokes', () => {
    expect(
      toSafeStyleSheet({
        '.a': { WebkitLineClamp: 3, gridColumnStart: 2, gridRow: 1, strokeWidth: 2, tabSize: 4 },
      }),
    ).toBe(
      '.a {\n  -webkit-line-clamp: 3;\n  grid-column-start: 2;\n  grid-row: 1;\n  stroke-width: 2;\n  tab-size: 4;\n}',
    )
  })

  it('keeps a number with a unit when it is passed as a string', () => {
    expect(toSafeStyleSheet({ '.a': { width: '100px' } })).toBe('.a {\n  width: 100px;\n}')
  })

  it('writes vendor-prefixed property names the way CSS spells them', () => {
    expect(
      toSafeStyleSheet({
        '.a': { WebkitTransition: 'none', backgroundColor: 'red', msTransform: 'none' },
      }),
    ).toBe('.a {\n  -webkit-transition: none;\n  background-color: red;\n  -ms-transform: none;\n}')
  })

  it('stops at the nesting limit', () => {
    const { onReject, rejections } = collect()
    expect(toSafeStyleSheet({ a: { b: { '--x': '1' } } }, { maxDepth: 1, onReject })).toBe('')
    expect(rejections[0]?.reason).toBe('Rule is nested too deeply')
  })
  it.each([
    ['cross-fade', 'cross-fade(red, blue 50%)'],
    ['vendor prefix', '-webkit-image-set("a.png" 1x)'],
    ['attr', 'attr(data-x)'],
    ['unknown function', 'frobnicate(1)'],
    ['allowed outer, unsafe inner', 'calc(1px + url(x))'],
  ])('drops a value with a function that is not allowed (%s)', (_, value) => {
    const { onReject, rejections } = collect()
    expect(toSafeStyleSheet({ ':root': { background: value } }, { onReject })).toBe('')
    expect(rejections[0]?.reason).toMatch(/^Value uses a function that isn't allowed/)
  })
  it.each([
    'color-mix(in oklch, var(--a) 40%, white)',
    'repeating-linear-gradient(45deg, oklch(0.5 0.1 200), transparent 10px)',
    'clamp(1rem, calc(0.5rem + 2vw), 3rem)',
    'translateX(10px) rotate(5deg)',
    'drop-shadow(0 0 2px rgb(0 0 0 / 50%))',
  ])('keeps allowed functions: %s', (value) => {
    expect(toSafeStyleSheet({ ':root': { '--x': value } })).toBe(`:root {\n  --x: ${value};\n}`)
  })
  it('drops an at-rule with characters outside its allowlist', () => {
    const { onReject, rejections } = collect()
    expect(toSafeStyleSheet({ '@import url(x)': { a: { color: 'red' } } }, { onReject })).toBe('')
    expect(rejections).toHaveLength(1)
  })
})
