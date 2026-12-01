import { defineConfig } from 'vite-plus'

import oxfmtConfig from '@homestuck/oxfmt-config'
import oxlintConfig from '@homestuck/oxlint-config'

export default defineConfig({
  fmt: oxfmtConfig,
  lint: {
    ...oxlintConfig,
    // Generated API report, and an example that installs its own dependencies from the SDK tarball.
    ignorePatterns: [
      ...(oxlintConfig.ignorePatterns ?? []),
      'packages/sdk/api/',
      'packages/sdk/example/',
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
