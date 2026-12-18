import { defineConfig } from 'vite-plus'

import oxfmtConfig from '@homestuck/oxfmt-config'
import oxlintConfig from '@homestuck/oxlint-config'

export default defineConfig({
  fmt: oxfmtConfig,
  lint: {
    ...oxlintConfig,
    // The SDK's generated API report and its example and starter apps, which install their own dependencies.
    ignorePatterns: [
      ...(oxlintConfig.ignorePatterns ?? []),
      'packages/sdk/api/',
      'packages/sdk/example/',
      'packages/sdk/starter/',
    ],
    options: { reportUnusedDisableDirectives: 'warn', typeAware: true, typeCheck: true },
  },
  run: {
    tasks: {
      check: 'vp check',
    },
  },
  staged: {
    '*': 'vp check --fix',
  },
})
