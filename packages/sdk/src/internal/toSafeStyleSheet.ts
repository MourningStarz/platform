import type { CSSSelector } from './css'

import { toKebabCase } from '@homestuck/utils/toKebabCase'

/**
 * A declaration or rule that was dropped because it could not be written safely.
 */
export type StyleSheetRejection = {
  property?: string
  reason: string
  selector: string
}

export type ToSafeStyleSheetOptions = {
  /**
   * Wraps the output in `@layer <name> { … }`. Must be a valid layer name such as `theme` or
   * `theme.site`.
   */
  layer?: string
  /**
   * Deepest selector nesting allowed. Deeper rules are dropped.
   */
  maxDepth?: number
  /**
   * Called once for every dropped rule or declaration, for example to log it.
   */
  onReject?: (rejection: StyleSheetRejection) => void
}

const MAX_VALUE_LENGTH = 256

const MAX_SELECTOR_LENGTH = 256

const LAYER_NAME = /^[a-z][\da-z-]*(?:\.[a-z][\da-z-]*)*$/

const CUSTOM_PROPERTY = /^--[\w-]+$/

const STANDARD_PROPERTY = /^-?[a-z]+(?:-[\da-z]+)*$/

/**
 * Characters allowed in style rule selectors: names, classes, ids, pseudo-classes and their
 * arguments, attribute selectors, combinators, lists, `&` and `*`. Braces, semicolons, `<`, `@`,
 * `!`, `/`, backslashes and control characters are rejected, so CSS escapes such as `.a\\:b` aren't
 * supported. Conditional at-rules are checked separately by `AT_RULE`.
 */
const SELECTOR = /^[\w\s.#:,>+~*&()[\]="'^$|-]+$/

/**
 * Nested conditional at-rules such as `@media (prefers-color-scheme: dark)`.
 */
const AT_RULE = /^@(?:media|supports|container)\s[\w\s:().,=>%-]+$/

/**
 * Anything that could end the style element, end or open a rule or declaration, start a comment,
 * escape characters, or add `!important`.
 */
const UNSAFE_VALUE_CHARACTERS = /[<>{};\\@!]|\/\*|\*\//

/**
 * Whether the string contains a C0 control character (U+0000 to U+001F) or DEL (U+007F).
 */
const hasControlCharacters = (value: string) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index) ?? 0
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * CSS functions allowed in values. Anything else is rejected, including functions that load
 * resources or run code (`url`, `image-set`, `cross-fade`, `element`, `paint`, `src`,
 * `expression`), `attr`, and vendor-prefixed names, so new or unknown functions are unsafe by
 * default.
 */
const SAFE_VALUE_FUNCTIONS = new Set([
  // Math and references
  'abs',
  'acos',
  'asin',
  'atan',
  'atan2',
  'calc',
  'clamp',
  'cos',
  'env',
  'exp',
  'hypot',
  'log',
  'max',
  'min',
  'mod',
  'pow',
  'rem',
  'round',
  'sign',
  'sin',
  'sqrt',
  'tan',
  'var',
  // Color
  'color',
  'color-mix',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'light-dark',
  'oklab',
  'oklch',
  'rgb',
  'rgba',
  // Gradients
  'conic-gradient',
  'linear-gradient',
  'radial-gradient',
  'repeating-conic-gradient',
  'repeating-linear-gradient',
  'repeating-radial-gradient',
  // Transforms
  'matrix',
  'matrix3d',
  'perspective',
  'rotate',
  'rotate3d',
  'rotatex',
  'rotatey',
  'rotatez',
  'scale',
  'scale3d',
  'scalex',
  'scaley',
  'scalez',
  'skew',
  'skewx',
  'skewy',
  'translate',
  'translate3d',
  'translatex',
  'translatey',
  'translatez',
  // Filters
  'blur',
  'brightness',
  'contrast',
  'drop-shadow',
  'grayscale',
  'hue-rotate',
  'invert',
  'opacity',
  'saturate',
  'sepia',
  // Easing, grid and shapes
  'circle',
  'cubic-bezier',
  'ellipse',
  'fit-content',
  'inset',
  'linear',
  'minmax',
  'polygon',
  'repeat',
  'steps',
])
const VALUE_FUNCTION = /(-?[a-z][\w-]*)\s*\(/gi
const unsafeFunction = (value: string) => {
  for (const [, name] of value.matchAll(VALUE_FUNCTION)) {
    if (name && !SAFE_VALUE_FUNCTIONS.has(name.toLowerCase())) return name
  }
  return undefined
}

const hasCommentMarkers = (value: string) => value.includes('/*') || value.includes('*/')

const isBalanced = (value: string) => {
  let depth = 0
  let quote: '"' | "'" | undefined
  for (const character of value) {
    if (quote) {
      if (character === quote) quote = undefined
    } else if (character === '"' || character === "'") {
      quote = character
    } else if (character === '(') {
      depth += 1
    } else if (character === ')') {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0 && !quote
}

const isSafeSelector = (selector: string) =>
  selector.length > 0 &&
  selector.length <= MAX_SELECTOR_LENGTH &&
  !hasCommentMarkers(selector) &&
  isBalanced(selector) &&
  (SELECTOR.test(selector) || AT_RULE.test(selector))

const toPropertyName = (key: string) => (key.startsWith('--') ? key : toKebabCase(key))

const isSafePropertyName = (name: string) =>
  CUSTOM_PROPERTY.test(name) || STANDARD_PROPERTY.test(name)

/**
 * Returns the value as CSS text, or a reason it can't be written.
 */
const toValue = (value: unknown): { css: string } | { reason: string } | undefined => {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { css: String(value) } : { reason: 'Number is not finite' }
  }
  if (typeof value !== 'string') return { reason: 'Value is not a string or number' }
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  if (trimmed.length > MAX_VALUE_LENGTH) return { reason: 'Value is too long' }
  if (UNSAFE_VALUE_CHARACTERS.test(trimmed) || hasControlCharacters(trimmed)) {
    return { reason: 'Value contains unsafe characters' }
  }
  const fn = unsafeFunction(trimmed)
  if (fn) return { reason: `Value uses a function that isn't allowed: ${fn}()` }
  if (!isBalanced(trimmed)) return { reason: 'Value has unbalanced quotes or parentheses' }
  return { css: trimmed }
}

const isRuleBody = (value: unknown): value is CSSSelector =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Serializes a `CSSSelector` object to CSS that is safe to place inside a `<style>` element.
 *
 * Selectors, property names and values are checked against allowlists. Anything that fails is
 * dropped (and reported through `onReject`) rather than escaped, so CMS-controlled values can't
 * close the style element, break out of a declaration, add rules, or load resources. Empty and
 * `undefined` values are skipped so they don't override defaults with an empty value. Custom
 * property names (`--name`) are kept as written; other property names are converted to kebab case.
 *
 * @example
 *   toSafeStyleSheet({ ':root': { '--background': '#ff0000' } }) // ':root {\n  --background: #ff0000;\n}'
 *
 * @param value The style sheet object.
 * @param options Layer, nesting limit and rejection callback.
 * @returns {string} CSS text, or an empty string when nothing is safe to write.
 * @throws {TypeError} When `options.layer` is not a valid layer name.
 */
export const toSafeStyleSheet = (
  value: CSSSelector | null | undefined,
  { layer, maxDepth = 4, onReject }: ToSafeStyleSheetOptions = {},
): string => {
  if (layer !== undefined && !LAYER_NAME.test(layer)) {
    throw new TypeError(`Invalid cascade layer name: ${layer}`)
  }
  if (!value) return ''

  const reject = (rejection: StyleSheetRejection) => {
    onReject?.(rejection)
  }

  const serialize = (rules: CSSSelector, depth: number): string[] => {
    const lines: string[] = []
    const indent = '  '.repeat(depth)
    for (const [selector, body] of Object.entries(rules)) {
      if (!isRuleBody(body)) {
        reject({ reason: 'Rule body is not an object', selector })
        continue
      }
      if (!isSafeSelector(selector)) {
        reject({ reason: 'Selector contains unsafe characters', selector })
        continue
      }
      if (depth >= maxDepth) {
        reject({ reason: 'Rule is nested too deeply', selector })
        continue
      }
      const inner: string[] = []
      for (const [key, entry] of Object.entries(body)) {
        if (isRuleBody(entry)) {
          inner.push(...serialize({ [key]: entry }, depth + 1))
          continue
        }
        const property = toPropertyName(key)
        if (!isSafePropertyName(property)) {
          reject({ property: key, reason: 'Property name is not allowed', selector })
          continue
        }
        const result = toValue(entry)
        if (!result) continue
        if ('reason' in result) {
          reject({ property, reason: result.reason, selector })
          continue
        }
        inner.push(`${indent}  ${property}: ${result.css};`)
      }
      if (inner.length > 0) lines.push(`${indent}${selector} {`, ...inner, `${indent}}`)
    }
    return lines
  }

  const css = serialize(value, 0).join('\n')
  if (!css || !layer) return css
  return `@layer ${layer} {\n${css}\n}`
}
