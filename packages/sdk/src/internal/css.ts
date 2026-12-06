import type React from 'react'

export type CSSCustomProperty = Record<`--${string}`, string | number | undefined>

export type CSSProperties = React.CSSProperties & CSSCustomProperty

/**
 * A nested object of CSS rules: selectors map to declarations or to more selectors.
 *
 * @example
 *   ;({ '.card': { color: 'red', '&:hover': { color: 'blue' } } })
 */
export type CSSSelector = {
  [selector: string]: CSSProperties | CSSSelector
}

export type { CSSSelector as CSSStyleSheet }
