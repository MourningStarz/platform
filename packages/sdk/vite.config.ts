import { defineNodeConfig } from '@homestuck/vitest-config/node'

const entries = ['types', 'ui', 'utils'] as const

export default defineNodeConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  pack: [
    {
      clean: true,
      dts: false,
      entry: Object.fromEntries(entries.map((name) => [`${name}/index`, `src/${name}/index.ts`])),
      format: 'esm',
      platform: 'neutral',
      tsconfig: 'tsconfig.build.json',
    },
    {
      clean: false,
      dts: { dtsInput: true, emitDtsOnly: true },
      entry: Object.fromEntries(
        entries.map((name) => [`${name}/index`, `./.dts/sdk/src/${name}/index.d.ts`]),
      ),
      format: 'esm',
      platform: 'neutral',
    },
  ],
  test: { include: ['src/**/*.test.{ts,tsx}'] },
})
