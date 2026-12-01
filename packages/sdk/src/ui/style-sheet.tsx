import type { CSSStyleSheet } from '../internal/css'
import type { ToSafeStyleSheetOptions } from '../internal/toSafeStyleSheet'

import { toSafeStyleSheet } from '../internal/toSafeStyleSheet'

type StyleSheetProps = Omit<React.ComponentProps<'style'>, 'children' | 'dangerouslySetInnerHTML'> &
  Pick<ToSafeStyleSheetOptions, 'layer' | 'onReject'> & {
    data: CSSStyleSheet
  }

/**
 * Renders a `CSSStyleSheet` object as a `<style>` element.
 *
 * The CSS is built with `toSafeStyleSheet`, so untrusted values can't close the element or inject
 * rules. Unsafe selectors, properties and values are dropped; pass `onReject` to log them. Callers
 * can't pass `children` or `dangerouslySetInnerHTML`.
 */
function StyleSheet({ data, layer, onReject, ...props }: StyleSheetProps) {
  const css = toSafeStyleSheet(data, { layer, onReject })

  if (!css) return null

  return (
    <style
      type="text/css"
      {...props}
      dangerouslySetInnerHTML={{ __html: css }}
      suppressHydrationWarning
    />
  )
}

export { StyleSheet }
export type { StyleSheetProps }
