import type { TestUserConfig } from 'vite-plus'

type CoverageOptions = NonNullable<TestUserConfig['coverage']>
/**
 * Shared v8 coverage settings. Spread into `test.coverage` or pass through `defineNodeConfig`.
 */
export const coverage = {
  exclude: ['**/*.test.*', '**/*.d.ts', '**/node_modules/**'],
  include: ['src/**/*.{ts,tsx}'],
  provider: 'v8',
  reporter: ['text-summary', 'lcov'],
} satisfies CoverageOptions
/**
 * Builds coverage settings with one minimum percentage for every metric.
 *
 * @example
 *   withThreshold(90) // for packages that need stricter coverage than the default
 *
 * @param percent The minimum percentage, from 0 to 100.
 */
export const withThreshold = (percent: number) =>
  ({
    ...coverage,
    thresholds: { branches: percent, functions: percent, lines: percent, statements: percent },
  }) satisfies CoverageOptions
