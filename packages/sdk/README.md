# @homestuck/sdk

Build sites, front ends and integrations on the Homestuck platform. One package with the design
tokens, styles, UI components, utilities and types the platform uses.

> Status: 0.x, private, not yet published. Entries can change before 1.0.

## Entries

| Import                                  | Contents                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `@homestuck/sdk/ui`                     | Components (`Button`, `Spinner`, `StyleSheet`) and hooks                    |
| `@homestuck/sdk/ui.css`                 | Prebuilt CSS for every `/ui` component, in `@layer components`. No Tailwind |
| `@homestuck/sdk/utils`                  | String helpers, `formatDateTime`, `isObject`, `sleep`, `toSafeStyleSheet`   |
| `@homestuck/sdk/types`                  | Shared TypeScript types, including `CSSStyleSheet`                          |
| `@homestuck/sdk/tokens/*.json`          | Design tokens (DTCG format)                                                 |
| `@homestuck/sdk/styles/layers.css`      | Cascade layer order                                                         |
| `@homestuck/sdk/styles/tokens.css`      | Color and gradient CSS variables, in `@layer tokens`                        |
| `@homestuck/sdk/styles/base.css`        | Base defaults, in `@layer base`                                             |
| `@homestuck/sdk/styles/tailwind.css`    | Tailwind v4 theme, variants and animations                                  |
| `@homestuck/sdk/config/tsconfig.*.json` | TypeScript configs to extend                                                |

## Styling

Without Tailwind:

```css
@import '@homestuck/sdk/styles/tokens.css';
@import '@homestuck/sdk/styles/base.css';
@import '@homestuck/sdk/ui.css';
```

With Tailwind v4:

```css
@import 'tailwindcss';
@import '@homestuck/sdk/styles/tokens.css';
@import '@homestuck/sdk/styles/tailwind.css';
@source '../node_modules/@homestuck/sdk';
```

Layer order: `reset, tokens, base, theme, components, effects, page, overrides`. Your own CSS in
`page` or `overrides` wins over the SDK.

## `StyleSheet`

Renders an object of CSS rules as a `<style>` element. Values are checked before they're written, so
untrusted data can't close the element or inject rules; unsafe parts are dropped.

```tsx
import { StyleSheet } from '@homestuck/sdk/ui'

;<StyleSheet
  data={{ ':root': { '--background': theme.background } }}
  layer="theme"
  onReject={console.warn}
/>
```

## Development

```sh
pnpm --filter @homestuck/sdk build          # dist/
pnpm --filter @homestuck/sdk test
pnpm --filter @homestuck/sdk check:package  # publint + "Are the types wrong?" on the packed tarball
pnpm --filter @homestuck/sdk api:check      # fails if api/sdk.api.d.ts is stale; api:update rewrites it
```

The SDK bundles the private workspace packages (`ui`, `utils`, `types`, `styles`, `tokens`) so only
`@homestuck/sdk` is published.
