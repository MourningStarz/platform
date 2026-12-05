/**
 * Converts a CSS property name written the way React writes it to the name CSS uses.
 *
 * Kept inside the SDK so the style sheet serializer does not depend on how a shared package splits
 * camel case.
 *
 * @example
 *   toKebab('backgroundColor') // 'background-color'
 *   toKebab('WebkitTransition') // '-webkit-transition'
 *   toKebab('msTransform') // '-ms-transform'
 *   toKebab('background-color') // 'background-color'
 *
 * @param value A property name in camel, Pascal or kebab case.
 * @returns {string} The kebab case name, with a leading hyphen for vendor prefixes.
 */
export const toKebab = (value: string): string =>
  value
    // React writes vendor prefixes as `WebkitX`, `MozX`, `OX` and `msX`.
    .replace(/^(Webkit|Moz|O|ms)(?=[A-Z])/, '-$1')
    .replaceAll(/([a-z\d])([A-Z])/g, '$1-$2')
    .replaceAll(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
