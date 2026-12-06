import type { ViteUserConfig } from 'vite-plus'

import { defineConfig } from 'vite-plus'
/**
 * Vite+ config for packages whose tests run in Node. Tests live next to the code as
 * `src/**\/*.test.ts`. `#` import aliases from `package.json` `imports` resolve without extra
 * setup.
 *
 * @example
 *   // vite.config.ts
 *   export default defineNodeConfig()
 *
 * @param overrides Config merged over the preset. `test` is merged one level deep.
 */
export const defineNodeConfig = (overrides: ViteUserConfig = {}) =>
  defineConfig({
    ...overrides,
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
      ...overrides.test,
    },
  })
