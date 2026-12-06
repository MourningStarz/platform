import type { ViteUserConfig } from 'vite-plus'

import { defineConfig } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'
/**
 * Vite+ config for packages with DOM code. Runs `src/**\/*.test.tsx` in headless Chromium through
 * Playwright. Requires `@vitest/browser-playwright` in the consuming package.
 *
 * @param overrides Config merged over the preset. `test` is merged one level deep.
 */
export const defineBrowserConfig = (overrides: ViteUserConfig = {}) =>
  defineConfig({
    ...overrides,
    test: {
      browser: {
        enabled: true,
        headless: true,
        instances: [{ browser: 'chromium' }],
        provider: playwright(),
      },
      include: ['src/**/*.test.tsx'],
      ...overrides.test,
    },
  })
