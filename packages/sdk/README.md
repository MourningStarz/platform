# @homestuck/sdk

Build sites, front ends and integrations on the Homestuck platform.

> Status: 0.x, private, not yet published. Entries may change before 1.0.

## Install

Not on npm yet. Until it is, build the package and install the tarball:

```sh
pnpm --filter @homestuck/sdk build
cd packages/sdk/dist && pnpm pack
# in your project:
npm install /path/to/homestuck-sdk-0.1.0.tgz
```

Once it's published, this becomes `npm install @homestuck/sdk`.

`react` and `react-dom` (19 or later) are optional peer dependencies: `/ui` needs them, styles,
tokens, utilities and types don't.

## Getting started

The fastest way in is the starter app in [`starter/`](./starter): copy the folder, install, run. It
uses the plain-CSS path below, a `Button`, a `StyleSheet` theme override and dark mode.

Pick the path that fits your project. Each is opt-in — import only what you need.

### Path 1 — just the styles (no framework required)

One line gets you the default theme, base defaults and all pre-built component styles:

```css
@import '@homestuck/sdk/styles/all.css';
```

That's it. The default theme is `mspa`. To use the neutral shadcn theme, import it after `all.css`
and set `data-theme="shadcn"` on `<html>` (or any ancestor):

```css
@import '@homestuck/sdk/styles/all.css';
@import '@homestuck/sdk/styles/theme-shadcn.css';
```

`ui.css` only contains the classes the SDK's own components use. It is not a utility framework: for
your own layout and spacing, write CSS or use Tailwind (path 2).

The character color palette (295 `--color-*` variables and a gradient) is not part of `all.css`.
Import it when you want those colors:

```css
@import '@homestuck/sdk/styles/palette.css';
```

### Path 2 — styles with React components

```sh
npm install react react-dom
```

```tsx
import { Button, Spinner, StyleSheet } from '@homestuck/sdk/ui'
```

Import the styles alongside:

```css
@import '@homestuck/sdk/styles/all.css';
```

Or, if you use Tailwind v4, skip `all.css` and use this instead:

```css
@import 'tailwindcss';
@import '@homestuck/sdk/styles/theme.css';
@import '@homestuck/sdk/styles/tailwind.css';
@source '../node_modules/@homestuck/sdk';
```

### Path 3 — utilities and types only (no CSS, no React)

```ts
import type { CSSProperties } from '@homestuck/sdk/types'
import { toKebabCase, toSafeStyleSheet } from '@homestuck/sdk/utils'
```

No side effects, fully tree-shakeable.

---

## Dark mode

Add the `dark` class to `<html>` (this is what `next-themes` does). Both themes switch their colors.
The `dark` class and `data-theme` have to be on the same element, usually `<html>`: a `data-theme`
on a child element does not pick up `dark` from an ancestor.

```html
<html class="dark" data-theme="shadcn"></html>
```

## `StyleSheet` component

Renders an object of CSS rules as a `<style>` element. Values are sanitized before they're written,
so untrusted data can't close the element or inject rules — unsafe parts are dropped with an
optional warning.

```tsx
import { StyleSheet } from '@homestuck/sdk/ui'

;<StyleSheet
  data={{ ':root': { '--background': theme.background } }}
  layer="theme"
  onReject={console.warn}
/>
```

---

## Entries

| Import                                   | Contents                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| `@homestuck/sdk/styles/all.css`          | Default theme + base + prebuilt component CSS. No Tailwind needed                   |
| `@homestuck/sdk/ui`                      | React components (`Button`, `Spinner`, `StyleSheet`) and hooks                      |
| `@homestuck/sdk/ui.css`                  | Prebuilt CSS for `/ui` components only, in `@layer components`                      |
| `@homestuck/sdk/utils`                   | String helpers, `isObject`, `sleep`, `toSafeStyleSheet`                             |
| `@homestuck/sdk/types`                   | Shared TypeScript types, including `CSSProperties`                                  |
| `@homestuck/sdk/tokens/*.json`           | Design tokens in DTCG format                                                        |
| `@homestuck/sdk/styles/layers.css`       | Cascade layer declaration only                                                      |
| `@homestuck/sdk/styles/palette.css`      | Opt-in character colors and gradient (`--color-*`), in `@layer tokens`              |
| `@homestuck/sdk/styles/theme.css`        | Default theme (mspa): `--primary`, `--background`, `--radius`..., in `@layer theme` |
| `@homestuck/sdk/styles/theme-shadcn.css` | Opt-in shadcn theme, applies under `data-theme="shadcn"`                            |
| `@homestuck/sdk/styles/base.css`         | Base defaults (`interpolate-size`, etc.), in `@layer base`                          |
| `@homestuck/sdk/styles/tailwind.css`     | Tailwind v4 theme mapping, variants and animations                                  |
| `@homestuck/sdk/config/tsconfig.*.json`  | TypeScript configs to extend (set your own `include`, `exclude`, `types`)           |

Layer order the SDK uses: `reset, tokens, base, theme, components, effects, page, overrides`. Your
own CSS in `page` or `overrides` always wins.

---

## Development

```sh
pnpm --filter @homestuck/sdk build          # writes dist/
pnpm --filter @homestuck/sdk test
pnpm --filter @homestuck/sdk check:package  # publint + "Are the types wrong?" on the packed tarball
pnpm --filter @homestuck/sdk api:check      # fails if api/sdk.api.d.ts is stale
pnpm --filter @homestuck/sdk api:update     # regenerate api/sdk.api.d.ts
pnpm --filter @homestuck/sdk test:example   # tarball install + plain and Tailwind builds
```

Publishing is off while `"private": true` in `package.json`; the published manifest in `dist/` keeps
that flag, so `pnpm publish dist` refuses. Set it to `false` only after the registry, scope and
provenance steps are done: confirm ownership of the `@homestuck` npm scope, set `access: public`,
publish from CI with npm provenance, and require 2FA for publishers.

The SDK bundles the private workspace packages (`ui`, `utils`, `types`, `styles`, `tokens`), so only
`@homestuck/sdk` is published. Private package names don't appear in the published JS or `.d.ts`.
